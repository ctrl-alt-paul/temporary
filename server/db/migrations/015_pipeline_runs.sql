-- Pipeline execution state — tracks server-side pipeline runs
CREATE TABLE IF NOT EXISTS pipeline_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  current_task_id TEXT,
  current_session_key TEXT,
  current_stage TEXT,
  from_stage TEXT NOT NULL,
  tasks_completed INTEGER DEFAULT 0,
  stages_completed INTEGER DEFAULT 0,
  total_cost_usd REAL DEFAULT 0,
  error TEXT,
  log_json TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_project ON pipeline_runs(project_id);
CREATE INDEX IF NOT EXISTS idx_pipeline_runs_status ON pipeline_runs(status);

-- Per-attempt token and cost tracking
-- Records every gateway call, including failed validation retries.
-- Deliverable gets cumulative SUM of all attempts for accurate cost reporting.
CREATE TABLE IF NOT EXISTS task_run_attempts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  session_key TEXT,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  model_used TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_run_attempts_task ON task_run_attempts(task_id);
