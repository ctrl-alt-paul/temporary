# Phase 6: Calendar, Scheduling & Cost Management

_Depends on: Backend Gateway phase (server-side task execution). Cannot build without it — scheduling and cost tracking require the backend to drive work and capture token usage._

---

## 1. What This Phase Delivers

1. **Calendar page** — visual schedule of past and planned work, month/week views, create scheduled runs
2. **Scheduler service** — automated work execution based on time, budget, and priority
3. **Cost ledger** — single source of truth for all token spend across projects, departments, task types
4. **Budget enforcement** — project-level, daily, and monthly caps that pause work automatically
5. **Cost dashboard widgets** — burn charts, breakdowns, utilisation gauges, weekly reports
6. **Autonomy levels** — manual → scheduled → autonomous progression
7. **Model-aware scheduling** — cheap models overnight, expensive for reviews during the day
8. **Notifications** — push alerts for deliverables, budget thresholds, errors (via OC Telegram/Signal)

---

## 2. Work Queue

### 2.1 DB Table: `work_queue`

```sql
CREATE TABLE IF NOT EXISTS work_queue (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,              -- 'pipeline' | 'task' | 'generate_tasks' | 'rd_scan' | 'proposal'
  project_id TEXT,                 -- null for system-level jobs (R&D)
  task_id TEXT,                    -- for single task runs
  priority TEXT DEFAULT 'medium',  -- critical | high | medium | low
  status TEXT DEFAULT 'queued',    -- queued | scheduled | running | completed | failed | cancelled | paused
  schedule_type TEXT NOT NULL,     -- 'immediate' | 'once' | 'recurring'
  cron_expression TEXT,            -- for recurring: '0 23 * * *' (11pm daily)
  scheduled_at TEXT,               -- for one-shot: ISO datetime (AEST)
  budget_cap_usd REAL,             -- max cost for this job (per execution for recurring)
  actual_cost_usd REAL DEFAULT 0,  -- accumulated cost (reset per cycle for recurring)
  model_override TEXT,             -- override model for this job (e.g., 'anthropic/claude-sonnet-4-6')
  config_json TEXT,                -- job-specific: { fromStage, taskIds, subreddits, etc. }
  result_json TEXT,                -- outcome: { tasksCompleted, totalCost, warnings, etc. }
  error TEXT,
  retry_count INTEGER DEFAULT 0,
  max_retries INTEGER DEFAULT 3,
  last_run_at TEXT,
  next_run_at TEXT,                -- computed from cron_expression or scheduled_at
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT DEFAULT 'ceo',   -- 'ceo' | 'dex' | 'system'
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wq_status ON work_queue(status);
CREATE INDEX IF NOT EXISTS idx_wq_next_run ON work_queue(next_run_at);
CREATE INDEX IF NOT EXISTS idx_wq_project ON work_queue(project_id);
```

### 2.2 Schedule Types

| Type | `scheduled_at` | `cron_expression` | Behaviour |
|---|---|---|---|
| `immediate` | null | null | Runs on next scheduler tick |
| `once` | ISO datetime | null | Runs at specified time, then status → completed |
| `recurring` | null | cron string | Runs on schedule, `next_run_at` recomputed after each run |

### 2.3 Job Types

| Type | Description | Output |
|---|---|---|
| `pipeline` | Run pipeline for a project from a stage | Deliverables for each task |
| `task` | Run a specific single task | One deliverable |
| `generate_tasks` | Generate tasks from a spec | Created tasks list |
| `rd_scan` | R&D intelligence scan (future) | Proposals |
| `proposal` | Generate proposal from R&D data (future) | Proposal record |

---

## 3. Scheduler Service

### 3.1 `server/services/schedulerService.js`

Runs inside the PS backend process. Ticks every 60 seconds.

```javascript
// Scheduler tick (every 60 seconds):
async function tick() {
  const now = new Date()

  // 1. Find due jobs
  const dueJobs = db.prepare(`
    SELECT * FROM work_queue
    WHERE status IN ('queued', 'scheduled')
    AND (
      (schedule_type = 'immediate')
      OR (schedule_type = 'once' AND scheduled_at <= ?)
      OR (schedule_type = 'recurring' AND next_run_at <= ?)
    )
    ORDER BY
      CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END,
      next_run_at ASC
  `).all(now.toISOString(), now.toISOString())

  // 2. For each due job:
  for (const job of dueJobs) {
    // a. Check autonomy level — is this job type allowed to auto-execute?
    if (!canAutoExecute(job)) continue

    // b. Check quiet hours — should background work run now?
    if (job.priority !== 'critical' && job.priority !== 'high' && isQuietHours(now)) continue

    // c. Check budget — can we afford this?
    if (!canAffordJob(job)) {
      if (job.budget_cap_usd) {
        updateJobStatus(job.id, 'paused', 'Budget cap reached')
        emitNotification('budget_cap', job)
      }
      continue
    }

    // d. Check concurrency — under the limit?
    const runningCount = db.prepare("SELECT COUNT(*) as c FROM work_queue WHERE status = 'running'").get().c
    if (runningCount >= settings.max_concurrent_jobs) continue

    // e. Execute
    await executeJob(job)
  }
}

async function executeJob(job) {
  updateJobStatus(job.id, 'running')

  try {
    const model = resolveModel(job) // job override → time-of-day default → project default

    switch (job.type) {
      case 'pipeline':
        await taskRunnerService.runPipeline(job.project_id, job.config_json.fromStage, { model })
        break
      case 'task':
        await taskRunnerService.runTask(job.task_id, { model })
        break
      case 'generate_tasks':
        await taskRunnerService.generateTasks(job.project_id, { model })
        break
      // Future: rd_scan, proposal
    }

    updateJobStatus(job.id, 'completed', null, { cost: actualCost })

    // For recurring: compute next_run_at from cron_expression
    if (job.schedule_type === 'recurring') {
      const next = computeNextRun(job.cron_expression)
      db.prepare('UPDATE work_queue SET next_run_at = ?, actual_cost_usd = 0, status = "scheduled" WHERE id = ?')
        .run(next, job.id)
    }
  } catch (err) {
    job.retry_count++
    if (job.retry_count >= job.max_retries) {
      updateJobStatus(job.id, 'failed', err.message)
      emitNotification('job_failed', job, err.message)
    } else {
      // Retry with backoff: 1min, 5min, 15min
      const backoff = [60, 300, 900][job.retry_count - 1] || 900
      const retryAt = new Date(Date.now() + backoff * 1000).toISOString()
      db.prepare('UPDATE work_queue SET retry_count = ?, next_run_at = ?, status = "scheduled" WHERE id = ?')
        .run(job.retry_count, retryAt, job.id)
    }
  }
}
```

### 3.2 Budget Checks

```javascript
function canAffordJob(job) {
  // 1. Job-level cap (per execution)
  if (job.budget_cap_usd && job.actual_cost_usd >= job.budget_cap_usd) return false

  // 2. Project-level budget
  if (job.project_id) {
    const project = getProject(job.project_id)
    const spent = getProjectTotalSpend(job.project_id) // from cost_ledger
    if (project.token_budget && spent >= project.token_budget) return false
  }

  // 3. Company daily cap
  const dailySpend = db.prepare(
    "SELECT COALESCE(SUM(cost_usd), 0) as total FROM cost_ledger WHERE date(created_at) = date('now')"
  ).get().total
  if (settings.daily_cap_usd && dailySpend >= settings.daily_cap_usd) return false

  // 4. Company monthly cap
  const monthlySpend = db.prepare(
    "SELECT COALESCE(SUM(cost_usd), 0) as total FROM cost_ledger WHERE created_at >= date('now', 'start of month')"
  ).get().total
  if (settings.monthly_cap_usd && monthlySpend >= settings.monthly_cap_usd) return false

  return true
}
```

Budget is a **gate before starting**, not a kill switch. Can't un-spend tokens mid-stream. If a task finishes over budget: deliverable saved, queue paused, CEO notified.

### 3.3 Model-Aware Scheduling

```javascript
function resolveModel(job) {
  // 1. Job-level override (explicit)
  if (job.model_override) return job.model_override

  // 2. Time-of-day default
  const hour = new Date().getHours()
  const isOvernight = hour < 6 || hour >= 22 // outside quiet hours
  if (isOvernight && settings.overnight_model) return settings.overnight_model

  // 3. Project/stage default (existing stageSettingsService)
  // 4. Department default
  // Falls through to existing model resolution
  return null // let existing resolution handle it
}
```

**Why this matters:** Sonnet is ~5x cheaper than Opus. Running 10 engineering tasks overnight on Sonnet vs Opus saves ~$8-12. Quality is usually sufficient for most tasks. CEO can force Opus for critical tasks via model override.

### 3.4 Autonomy Levels

| Level | What auto-executes | What needs CEO |
|---|---|---|
| `manual` | Nothing | Everything |
| `scheduled` | Jobs with `created_by: 'ceo'` and `schedule_type: 'once' or 'recurring'` | New schedules, immediate jobs, `created_by: 'dex'` jobs, deliverable approval |
| `autonomous` | All scheduled + `created_by: 'dex'` within budget | New projects, budget increases, final launch approval |

### 3.5 Quiet Hours

```json
{ "quiet_hours": { "start": "06:00", "end": "22:00", "timezone": "Australia/Brisbane" } }
```

During quiet hours (6am-10pm), only `critical` and `high` priority jobs run. Background work (pipelines, R&D) runs overnight. This prevents budget burns while Paul is working and wants to review things before more work starts.

### 3.6 Notification Batching

```javascript
// Notification queue — batched, not real-time
const pendingNotifications = []

// After each job completion:
pendingNotifications.push({ type: 'deliverable_ready', taskTitle, projectName })

// Every 30 minutes (or when critical):
function flushNotifications() {
  const deliverables = pendingNotifications.filter(n => n.type === 'deliverable_ready')
  if (deliverables.length > 0) {
    sendPush(`📋 ${deliverables.length} deliverable${deliverables.length > 1 ? 's' : ''} await review`)
  }
  // Budget alerts: immediate, not batched
  // Errors: immediate, not batched
}
```

**Push channel:** Send a message to Dex's session via the gateway HTTP API. OC routes it to Paul's Telegram/Signal. No new notification infrastructure needed.

---

## 4. Cost Ledger

### 4.1 DB Table: `cost_ledger`

```sql
CREATE TABLE IF NOT EXISTS cost_ledger (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  task_id TEXT,
  department_id TEXT,
  work_queue_id TEXT,
  type TEXT NOT NULL,              -- 'task' | 'pipeline' | 'generate_tasks' | 'rd_scan' | 'chat'
  model TEXT,
  tokens_input INTEGER NOT NULL DEFAULT 0,
  tokens_output INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  session_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_cl_project ON cost_ledger(project_id);
CREATE INDEX IF NOT EXISTS idx_cl_date ON cost_ledger(created_at);
CREATE INDEX IF NOT EXISTS idx_cl_type ON cost_ledger(type);
```

### 4.2 When Entries Are Created

Every gateway HTTP request that returns usage data → ledger entry. This happens in `taskRunnerService` after each task/generation completes.

The existing `task_deliverables` table keeps `tokens_input/output/cost_usd` for convenience on the deliverable review UI. The ledger is the authoritative aggregation source.

### 4.3 Backfill

After this phase ships: attempt to backfill existing deliverables that have zero costs. Two approaches:
1. Re-query gateway session history for sessions that still exist — extract usage data
2. For sessions that are gone: estimate from model pricing × typical token counts for task type

Backfill is best-effort. New data going forward is accurate.

---

## 5. Budget Settings

### 5.1 Company Budget Config

New section in Settings page (or dedicated Budget page):

```json
{
  "budget": {
    "daily_cap_usd": 10.00,
    "monthly_cap_usd": 200.00,
    "alert_thresholds": [0.5, 0.75, 0.9]
  },
  "scheduler": {
    "enabled": false,
    "max_concurrent_jobs": 3,
    "overnight_model": "anthropic/claude-sonnet-4-6",
    "premium_model": "anthropic/claude-opus-4-6",
    "quiet_hours": { "start": "06:00", "end": "22:00", "timezone": "Australia/Brisbane" }
  },
  "autonomy_level": "manual"
}
```

### 5.2 Project Budget

Already exists: `projects.token_budget` column. Currently unused because costs are zero. After backend gateway phase, this becomes meaningful.

Setting a project budget: Project Detail page → Settings tab (or inline on cost section).

### 5.3 Budget Alerts

| Threshold | Action |
|---|---|
| Project at 80% | Warning badge on project card (Dashboard + Projects page) |
| Project at 100% | Pause project in work queue, push notification |
| Daily spend at 90% | Alert banner on Dashboard |
| Daily spend at 100% | Pause all non-critical work, push notification |
| Monthly at 90% | Push notification |
| Monthly at 100% | Pause all scheduled work, push notification |
| Single task > $2.00 | Flag in deliverable review UI |

---

## 6. Calendar Page

### 6.1 Route: `/calendar`

### 6.2 Month View

- Grid of days, current month
- Each day shows:
  - Scheduled jobs as colour-coded pills (by project or type)
  - Completed jobs with ✓ overlay
  - Failed jobs with ✗ overlay
  - Running jobs with pulse animation
  - Budget spend bar at bottom of cell (height proportional to daily cap)
- Click day → expand to show job details
- Click job → link to project or edit schedule

### 6.3 Week View

- Timeline with hour slots
- Jobs shown as blocks on the timeline
- Running jobs highlighted with neon glow
- Historical jobs faded
- Click to schedule new work in a time slot

### 6.4 Schedule Dialog

Opened from: Calendar page, Project Detail page (schedule button), or Dashboard widget.

Fields:
1. **What:** dropdown — select project + action (pipeline from stage, specific task) or system job
2. **When:** radio — Now | Specific time (date+time picker) | Recurring (cron builder)
3. **Budget cap:** optional USD input (per execution)
4. **Model:** optional override dropdown (populated from models.list)
5. **Priority:** dropdown — critical | high | medium | low

Cron builder: simple UI for common patterns:
- Every day at [time]
- Every [weekday] at [time]
- Every [N] hours
- Custom cron expression (advanced)

### 6.5 Dashboard Calendar Widget

Small widget on CEO Dashboard showing next 7 days:
- Upcoming scheduled jobs (count per day)
- Today's spend vs daily cap (progress bar)
- "View Calendar →" link

---

## 7. Cost Dashboard Widgets

### 7.1 Added to CEO Dashboard

**Monthly burn chart** — bar chart, one bar per day of current month, budget line overlay. Shows actual spend vs budget trend.

**Project cost breakdown** — donut chart with neon project colours. Click slice → project detail.

**Department cost breakdown** — horizontal bars. Which departments are expensive.

**Cost per task type** — small table: scaffolding, feature, integration, test, spec, design. Avg cost + total. Helps calibrate estimates.

**Budget utilisation gauges** — one circular progress per active project. Green < 50%, yellow 50-80%, red > 80%.

**Top expensive tasks** — this week's top 5 most expensive tasks with cost, model, token count.

### 7.2 Cost Section on Project Detail

Already partially exists (project costs tab). After this phase:
- Real numbers instead of zeros
- Budget utilisation gauge
- Per-stage cost breakdown
- Per-department cost breakdown within project
- Cost trend (if project has been running multiple days)

### 7.3 Weekly Cost Report

Generated by scheduler every Monday morning. Stored as a system record. Optionally sent via push.

Contents:
- Total spend this week vs last week (trend arrow)
- Spend by project (top 5)
- Spend by department
- Top 5 most expensive tasks
- Budget utilisation % (monthly)
- Estimated vs actual per task type (calibration data)

---

## 8. Notifications

### 8.1 Push via OC Channels

The backend sends a message to Dex's chat session with a structured summary. OC routes it to Paul's configured channel (Telegram, Signal, etc.).

```javascript
async function sendNotification(message) {
  // Use the same gatewayHttpClient to send to a notification session
  const sessionKey = 'system:notifications'
  await gatewayHttpClient.send(sessionKey, message, {
    model: null // no model needed, this is just message delivery
  })
}
```

Actually — simpler: just `sendMessage` to Dex's main session or a dedicated notification session. OC handles the routing.

### 8.2 Notification Types

| Type | Channel | Timing |
|---|---|---|
| Deliverables ready | Push | Batched every 30 min: "3 deliverables await review" |
| Budget threshold | Push | Immediate: "Bankaroo at 90% of project budget ($4.50/$5.00)" |
| Pipeline error/blocked | Push | Immediate: "Bankaroo pipeline blocked — Task 3 failed validation 3 times" |
| Scheduled work complete | Push | Morning: "Overnight: 5 tasks done across 2 projects, $3.40 spent" |
| Weekly cost report | Push | Monday morning: summary |
| Job failed after retries | Push | Immediate: "Scheduled job failed 3 times — manual intervention needed" |

### 8.3 Notification Settings

```json
{
  "notifications": {
    "enabled": true,
    "channel": "telegram",
    "batch_interval_minutes": 30,
    "morning_summary_time": "07:00",
    "weekly_report_day": "monday",
    "quiet_during_quiet_hours": false
  }
}
```

---

## 9. Implementation Order

| # | Step | Effort | Depends On |
|---|---|---|---|
| 1 | `cost_ledger` table + migration | Small | Backend gateway phase complete |
| 2 | Write ledger entries from taskRunnerService | Small | cost_ledger table |
| 3 | Cost backfill for existing deliverables | Small | cost_ledger |
| 4 | Cost dashboard widgets (Dashboard) | Medium | cost_ledger |
| 5 | Cost section update (Project Detail) | Medium | cost_ledger |
| 6 | Budget settings UI (Settings page) | Small | — |
| 7 | `work_queue` table + migration | Small | — |
| 8 | `schedulerService.js` — tick loop | Medium | work_queue + taskRunnerService |
| 9 | Budget enforcement in scheduler | Medium | cost_ledger + settings |
| 10 | Schedule CRUD API endpoints | Small | work_queue |
| 11 | Calendar page — month view | Medium | Schedule API |
| 12 | Calendar page — week view | Medium | Schedule API |
| 13 | Schedule dialog component | Medium | Calendar page |
| 14 | Dashboard calendar widget | Small | Calendar |
| 15 | Autonomy level selector (Settings) | Small | Scheduler |
| 16 | Model-aware scheduling | Small | Scheduler |
| 17 | Quiet hours enforcement | Small | Scheduler |
| 18 | Notification system — push via OC | Medium | Scheduler + OC channels |
| 19 | Notification batching | Small | Notification system |
| 20 | Weekly cost report | Small | cost_ledger + notifications |
| 21 | Morning summary notification | Small | Scheduler + notifications |

---

## 10. Success Criteria

- [ ] Scheduled pipeline run executes at configured time without CEO interaction
- [ ] Recurring scheduled job re-runs on schedule
- [ ] Budget cap pauses work queue when threshold hit
- [ ] Budget alert push sent to CEO at 80%/90%/100% thresholds
- [ ] Cost dashboard shows accurate daily/monthly burn chart
- [ ] Project cost breakdown shows real per-department numbers
- [ ] Calendar month view shows scheduled and completed work
- [ ] Calendar week view shows timeline of work
- [ ] Schedule dialog creates immediate/one-shot/recurring jobs
- [ ] Model override applies correctly (Sonnet overnight, Opus daytime)
- [ ] Quiet hours prevent low-priority work during business hours
- [ ] Autonomy level "scheduled" auto-executes CEO-created scheduled jobs
- [ ] Deliverable-ready push notification batched correctly
- [ ] Morning summary notification after overnight work
- [ ] Weekly cost report generated and pushed
- [ ] Failed job retries with backoff, notifies after max retries
- [ ] All existing features still work

---

_Last updated: 2026-03-26_
