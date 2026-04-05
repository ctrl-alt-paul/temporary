# Phase 1B: Scheduler Service

## Purpose
Replaces `scanScheduler.js` with a unified scheduler that handles all job types. Ticks every 60s, checks for due jobs, dispatches to the appropriate service.

## File: `server/services/schedulerService.js`

### Tick Loop (runs every 60 seconds)

```javascript
async function tick() {
  const now = new Date()
  const dueJobs = workQueueService.getDueJobs(now.toISOString())
  // Sorted by priority (critical > high > medium > low), then next_run_at ASC

  for (const job of dueJobs) {
    const running = workQueueService.getRunning()
    if (running.length >= MAX_CONCURRENT) break

    await executeJob(job)
  }
}
```

### Job Dispatch

```javascript
async function executeJob(job) {
  // Pre-flight checks
  if (job.type === 'task' && !job.task_id) {
    cancelOrphanedJob(job, 'Referenced task was deleted')
    return
  }

  const runLogId = jobRunLogService.create({
    job_id: job.id,
    status: 'running',
    started_at: new Date().toISOString(),
    model_used: job.model_override,
  })

  workQueueService.update(job.id, { status: 'running', last_run_at: new Date().toISOString() })

  try {
    let result
    switch (job.type) {
      case 'task':
        result = await taskRunnerService.runTask(job.task_id, { model: job.model_override })
        break
      case 'pipeline':
        const config = JSON.parse(job.config_json || '{}')
        result = await taskRunnerService.runPipeline(job.project_id, config.fromStage, { model: job.model_override })
        break
      case 'scan':
        result = await dispatchScan(job)
        break
      case 'generate_tasks':
        result = await taskRunnerService.generateTasks(job.project_id, { model: job.model_override })
        break
      case 'general':
        result = await dispatchGeneral(job)
        break
    }

    completeJob(job, runLogId, result)
  } catch (err) {
    handleJobError(job, runLogId, err)
  }
}
```

### Stopping a Running Job

Uses the same stop flow as the Project Detail page stop button:

```javascript
async function stopJob(jobId) {
  const job = workQueueService.getById(jobId)
  if (job.status !== 'running') throw new Error('Job is not running')

  // Delegate to the appropriate service's stop mechanism
  switch (job.type) {
    case 'task':
      await taskRunnerService.stopTask(job.task_id)  // existing stop logic
      break
    case 'pipeline':
      await taskRunnerService.stopPipeline(job.project_id)
      break
    case 'scan':
      await scanExecutionService.stopScan(job)
      break
    case 'general':
      // General jobs run via gateway HTTP — cancel the pending request if possible
      break
  }

  workQueueService.update(jobId, { status: 'cancelled', completed_at: new Date().toISOString() })
  jobRunLogService.complete(jobId, { status: 'stopped' })
}
```

### Budget Enforcement

Checked at two points:

**Pre-execution:** Before `executeJob`, if `budget_cap_usd` is set, compare against average cost from `job_run_log` for this job. If last 3 runs averaged >120% of cap, flag and skip (status → `paused`, error message explains why).

**Post-execution:** After completion, log actual cost to `job_run_log`. If `actual_cost_usd > budget_cap_usd`, add warning to `result_json`: `{ "budget_exceeded": true, "overspend": 0.45 }`. For recurring jobs, auto-pause if overspend >150% of cap on 2 consecutive runs.

```javascript
function checkBudgetPreFlight(job) {
  if (!job.budget_cap_usd) return true
  const recentRuns = jobRunLogService.getRecent(job.id, 3)
  if (recentRuns.length === 0) return true
  const avgCost = recentRuns.reduce((s, r) => s + r.actual_cost_usd, 0) / recentRuns.length
  if (avgCost > job.budget_cap_usd * 1.2) {
    workQueueService.update(job.id, {
      status: 'paused',
      error: `Auto-paused: avg cost $${avgCost.toFixed(2)} exceeds cap $${job.budget_cap_usd.toFixed(2)}`
    })
    return false
  }
  return true
}
```

### Scan Dispatch (absorbs scanScheduler.js logic)

```javascript
async function dispatchScan(job) {
  const config = JSON.parse(job.config_json || '{}')
  return await createAndExecuteScan({
    mode: config.mode,
    depth: config.depth,
    profileId: config.profile_id,
    model: job.model_override,
  })
}
```

### General Job Dispatch

```javascript
async function dispatchGeneral(job) {
  const config = JSON.parse(job.config_json || '{}')
  const result = await gatewayHttpClient.chatCompletion({
    model: job.model_override || 'anthropic/claude-sonnet-4-6',
    messages: [{ role: 'user', content: config.prompt }],
    sessionKey: config.sessionKey || 'system:scheduled',
  })

  const summary = result.content?.substring(0, 500)

  // Store result
  workQueueService.update(job.id, {
    result_json: JSON.stringify({ response: summary }),
    notify_summary: summary,
  })

  return { summary }
}
```

### Notification Dispatch

After `completeJob`, if `notify_on_complete` is set:

```javascript
async function sendCompletionNotification(job, runLog) {
  if (!job.notify_on_complete) return

  const message = `✅ Scheduled job complete: ${job.title}\n${job.notify_summary || 'No summary'}`

  if (['dashboard', 'both'].includes(job.notify_on_complete)) {
    // Emit to dashboard via SSE/WebSocket (same pattern as existing status updates)
    broadcastEvent('job:completed', { jobId: job.id, title: job.title, summary: job.notify_summary })
  }

  if (['telegram', 'both'].includes(job.notify_on_complete)) {
    // Send via OpenClaw gateway → Telegram session
    await gatewayHttpClient.sendMessage({
      sessionKey: 'telegram:paul',  // configured Telegram session
      message,
    })
  }
}
```

Failed jobs also notify (with ❌ prefix and error) if `notify_on_complete` is set.

### Error Handling + Retry

```javascript
function handleJobError(job, runLogId, err) {
  jobRunLogService.complete(runLogId, {
    status: 'failed',
    error: err.message,
  })

  const newRetry = job.retry_count + 1
  if (newRetry >= job.max_retries) {
    workQueueService.update(job.id, {
      status: 'failed',
      error: err.message,
      retry_count: newRetry,
    })
    sendCompletionNotification(job, { status: 'failed', error: err.message })
  } else {
    const backoffSec = [60, 300, 900][newRetry - 1] || 900
    const retryAt = new Date(Date.now() + backoffSec * 1000).toISOString()
    workQueueService.update(job.id, {
      status: 'scheduled',
      retry_count: newRetry,
      next_run_at: retryAt,
      error: err.message,
    })
  }
}
```

### Recurring Job Completion

```javascript
function completeJob(job, runLogId, result) {
  jobRunLogService.complete(runLogId, {
    status: 'completed',
    actual_cost_usd: result?.cost || 0,
    result_summary: result?.summary?.substring(0, 500),
  })

  if (job.schedule_type === 'recurring') {
    const nextRun = computeNextRun(job.cron_expression, job.timezone)
    workQueueService.update(job.id, {
      status: 'scheduled',
      actual_cost_usd: 0,  // reset per cycle (historical cost in job_run_log)
      next_run_at: nextRun,
      completed_at: new Date().toISOString(),
    })
  } else {
    workQueueService.update(job.id, {
      status: 'completed',
      completed_at: new Date().toISOString(),
    })
  }

  sendCompletionNotification(job, { status: 'completed' })
}
```

### Cron Parsing

```bash
npm install cron-parser
```

```javascript
import { parseExpression } from 'cron-parser'

function computeNextRun(cronExpression, timezone = 'Australia/Brisbane') {
  const interval = parseExpression(cronExpression, { tz: timezone })
  return interval.next().toISOString()
}
```

### Public API

```javascript
export function startScheduler(intervalMs = 60_000)
export function stopScheduler()
export function getStatus()           // { running, jobCounts, nextDueAt }
export function runJobNow(jobId)      // respects concurrency limit — queues if at capacity
export function stopJob(jobId)        // stop a running job (same as task stop button)
```

### REST API: `server/routes/scheduler.js`

| Method | Path | Description |
|---|---|---|
| GET | `/api/scheduler/status` | Running state + queue counts |
| POST | `/api/scheduler/start` | Start the tick loop |
| POST | `/api/scheduler/stop` | Stop the tick loop |

### Migration from scanScheduler.js

1. Build `schedulerService.js` with scan support
2. Migrate existing scan profiles with schedules → create matching `work_queue` entries (type: 'scan')
3. Update `scanProfileRepo` — `next_run_at` and `last_run_at` now live on work_queue, not scan_profiles
4. Remove `scanScheduler.js` import from `index.js`
5. Start `schedulerService` in `index.js` instead
6. Update `SchedulerService.ts` frontend to use new `/api/scheduler/*` endpoints
7. Update Discover page to use new scheduler status endpoint

### Concurrency

- Default `MAX_CONCURRENT = 2`
- Jobs queued by priority: critical > high > medium > low
- Within same priority: ordered by `next_run_at` ASC (earliest first)
- `run-now` respects the limit — if at capacity, job is queued with `next_run_at = now` (runs on next tick when a slot opens)

_Last updated: 2026-04-05_
