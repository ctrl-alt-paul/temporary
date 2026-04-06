CREATE TABLE IF NOT EXISTS job_run_log (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  duration_sec INTEGER,
  actual_cost_usd REAL DEFAULT 0,
  model_used TEXT,
  result_summary TEXT,
  error TEXT,
  output_json TEXT,

  FOREIGN KEY (job_id) REFERENCES work_queue(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jrl_job ON job_run_log(job_id);
CREATE INDEX IF NOT EXISTS idx_jrl_started ON job_run_log(started_at);
CREATE INDEX IF NOT EXISTS idx_jrl_status ON job_run_log(status);
