# Phase 1A: Work Queue Table

## Migration: `036_work_queue.sql`

```sql
CREATE TABLE IF NOT EXISTS work_queue (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  -- 'task' | 'pipeline' | 'scan' | 'generate_tasks' | 'general'
  -- 'general' = arbitrary Dex work (research, briefings, reports, reminders)

  project_id TEXT,              -- null for system-level / general jobs
  task_id TEXT,                 -- for single task runs
  title TEXT NOT NULL,          -- human-readable: "Run Bankaroo pipeline" / "Brief Paul on CDR spec"
  description TEXT,             -- detail for general jobs (Dex prompt, research topic, etc.)

  priority TEXT DEFAULT 'medium',   -- critical | high | medium | low
  status TEXT DEFAULT 'queued',     -- queued | scheduled | running | completed | failed | cancelled | paused

  schedule_type TEXT NOT NULL,      -- 'immediate' | 'once' | 'recurring'
  cron_expression TEXT,             -- for recurring: '0 22 * * *' (10pm daily)
  scheduled_at TEXT,                -- for one-shot: ISO datetime
  timezone TEXT DEFAULT 'Australia/Brisbane',

  estimated_duration_min INTEGER DEFAULT 30,  -- estimated run time in minutes
  -- Defaults by type: task=30, pipeline=60, scan=15, general=15, generate_tasks=20
  -- Used by calendar for block height and conflict detection

  budget_cap_usd REAL,             -- max cost per execution (null = no cap)
  actual_cost_usd REAL DEFAULT 0,
  model_override TEXT,             -- e.g. 'anthropic/claude-sonnet-4-6'

  notify_on_complete TEXT,         -- null | 'dashboard' | 'telegram' | 'both'
  notify_summary TEXT,             -- brief summary to include in notification (generated post-run)

  config_json TEXT,                -- job-specific config (JSON string)
  result_json TEXT,                -- outcome after completion (JSON string)
  error TEXT,

  retry_count INTEGER DEFAULT 0,
  max_retries INTEGER DEFAULT 3,

  last_run_at TEXT,
  next_run_at TEXT,                -- computed from cron or scheduled_at
  completed_at TEXT,

  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT DEFAULT 'ceo',   -- 'ceo' | 'dex' | 'system'

  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_wq_status ON work_queue(status);
CREATE INDEX IF NOT EXISTS idx_wq_next_run ON work_queue(next_run_at);
CREATE INDEX IF NOT EXISTS idx_wq_project ON work_queue(project_id);
CREATE INDEX IF NOT EXISTS idx_wq_type ON work_queue(type);
CREATE INDEX IF NOT EXISTS idx_wq_scheduled_at ON work_queue(scheduled_at);
```

## Job Run Log: `037_job_run_log.sql`

Every execution (including retries) gets a log entry. Source of truth for historical cost queries.

```sql
CREATE TABLE IF NOT EXISTS job_run_log (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL,            -- 'completed' | 'failed' | 'cancelled' | 'stopped'
  started_at TEXT NOT NULL,
  completed_at TEXT,
  duration_sec INTEGER,
  actual_cost_usd REAL DEFAULT 0,
  model_used TEXT,
  result_summary TEXT,             -- short outcome (first 500 chars or generated summary)
  error TEXT,
  output_json TEXT,                -- full output if needed (CLI session id, scan id, etc.)

  FOREIGN KEY (job_id) REFERENCES work_queue(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jrl_job ON job_run_log(job_id);
CREATE INDEX IF NOT EXISTS idx_jrl_started ON job_run_log(started_at);
CREATE INDEX IF NOT EXISTS idx_jrl_status ON job_run_log(status);
```

**Cost queries use `job_run_log`**, not `work_queue.actual_cost_usd`. Example:
```sql
SELECT SUM(actual_cost_usd) FROM job_run_log
WHERE started_at >= '2026-04-01' AND started_at < '2026-05-01';
```

## Job Types

| Type | `project_id` | `task_id` | Default duration | What it does |
|---|---|---|---|---|
| `task` | required | required | 30 min | Run a single project task via CLI engine |
| `pipeline` | required | null | 60 min | Run pipeline from a stage (config_json has `fromStage`) |
| `scan` | optional | null | 15 min | D&V scan (config_json has `mode`, `depth`, `profile_id`) |
| `generate_tasks` | required | null | 20 min | Generate tasks from brief/spec |
| `general` | null | null | 15 min | Arbitrary work for Dex — research, briefings, reminders, reports |

## `config_json` Schemas (by type)

**task / pipeline:**
```json
{ "fromStage": "build", "taskIds": ["abc", "def"] }
```

**scan:**
```json
{ "mode": "competitive", "depth": "deep", "profile_id": "prof-123", "sectors": ["fintech"] }
```

**general:**
```json
{ "prompt": "Research CDR API changes and brief Paul", "deliveryChannel": "chat", "sessionKey": "main" }
```

## Schedule Types

| Type | `scheduled_at` | `cron_expression` | Behaviour |
|---|---|---|---|
| `immediate` | null | null | Runs on next scheduler tick |
| `once` | ISO datetime | null | Runs at specified time → status = completed |
| `recurring` | null | cron string | Runs on schedule, next_run_at recomputed after each run |

## Orphaned Task Handling

`task_id` FK uses `ON DELETE SET NULL`. When a task is deleted:
- Scheduler checks for null `task_id` on `type: 'task'` jobs before execution
- Auto-cancels with `error: 'Referenced task was deleted'`
- Logs to `job_run_log` with status `cancelled`

## Backend Service: `workQueueService.js`

```
create(data) → id
getById(id) → job | null
list({ status, type, projectId, limit, offset }) → jobs[]
update(id, data) → ok
cancel(id) → ok (sets status = 'cancelled')
pause(id) → ok (sets status = 'paused', preserves cron/schedule)
resume(id) → ok (recomputes next_run_at, sets status = 'scheduled')
getUpcoming(days) → jobs due in next N days
getRunning() → currently running jobs
getDueJobs(now) → jobs where next_run_at <= now AND status in ('queued', 'scheduled')
computeNextRun(cronExpression, timezone) → ISO datetime
getConflicts(scheduledAt, durationMin) → overlapping jobs at that time window
bulkCreate(jobs[]) → ids[] (atomic transaction)
getCostForPeriod(startDate, endDate) → { total, byType, byProject } (from job_run_log)
```

## REST API: `server/routes/workQueue.js`

| Method | Path | Description |
|---|---|---|
| GET | `/api/work-queue` | List jobs (query: status, type, projectId, limit) |
| GET | `/api/work-queue/upcoming` | Next 7 days of scheduled work |
| GET | `/api/work-queue/running` | Currently running jobs |
| GET | `/api/work-queue/conflicts` | Check conflicts (query: at, duration) |
| POST | `/api/work-queue` | Create a job |
| POST | `/api/work-queue/bulk` | Create multiple jobs (array body) |
| PATCH | `/api/work-queue/:id` | Update a job |
| POST | `/api/work-queue/:id/pause` | Pause a job (recurring stays configured) |
| POST | `/api/work-queue/:id/resume` | Resume a paused job |
| DELETE | `/api/work-queue/:id` | Cancel/delete a job |
| POST | `/api/work-queue/:id/run-now` | Force-run (respects concurrency limit, queues if at capacity) |
| POST | `/api/work-queue/:id/stop` | Stop a running job (same flow as task stop button) |
| GET | `/api/work-queue/:id/logs` | Get run log entries for a job |
| GET | `/api/work-queue/cost-summary` | Cost summary for period (query: start, end) |

## Frontend Service: `src/services/WorkQueueService.ts`

Mirrors the API — `fetchJson` pattern matching all existing services.

## Validation Rules
- `type` must be one of the enum values
- `schedule_type` must be one of: immediate, once, recurring
- `once` requires `scheduled_at` (ISO string, must be in the future)
- `recurring` requires `cron_expression` (validated server-side)
- `task` type requires both `project_id` and `task_id`
- `pipeline` type requires `project_id`
- `general` type requires `title` and `description`
- `budget_cap_usd` if set must be > 0
- `estimated_duration_min` must be > 0 (defaults applied per type if omitted)
- `notify_on_complete` must be null or one of: 'dashboard', 'telegram', 'both'

_Last updated: 2026-04-05_
