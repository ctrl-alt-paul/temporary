CREATE TABLE IF NOT EXISTS work_queue (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  -- 'task' | 'pipeline' | 'scan' | 'generate_tasks' | 'general'

  project_id TEXT,
  task_id TEXT,
  title TEXT NOT NULL,
  description TEXT,

  priority TEXT DEFAULT 'medium',
  status TEXT DEFAULT 'queued',

  schedule_type TEXT NOT NULL,
  cron_expression TEXT,
  scheduled_at TEXT,
  timezone TEXT DEFAULT 'Australia/Brisbane',

  estimated_duration_min INTEGER DEFAULT 30,

  budget_cap_usd REAL,
  actual_cost_usd REAL DEFAULT 0,
  model_override TEXT,

  notify_on_complete TEXT,
  notify_summary TEXT,

  config_json TEXT,
  result_json TEXT,
  error TEXT,

  retry_count INTEGER DEFAULT 0,
  max_retries INTEGER DEFAULT 3,

  last_run_at TEXT,
  next_run_at TEXT,
  completed_at TEXT,

  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT DEFAULT 'ceo',

  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_wq_status ON work_queue(status);
CREATE INDEX IF NOT EXISTS idx_wq_next_run ON work_queue(next_run_at);
CREATE INDEX IF NOT EXISTS idx_wq_project ON work_queue(project_id);
CREATE INDEX IF NOT EXISTS idx_wq_type ON work_queue(type);
CREATE INDEX IF NOT EXISTS idx_wq_scheduled_at ON work_queue(scheduled_at);
