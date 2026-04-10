-- Persists workflow AI review sessions so users can see history,
-- compare results across runs, and resume the approve/apply flow.
CREATE TABLE IF NOT EXISTS os_workflow_reviews (
  id                TEXT PRIMARY KEY,
  workflow_id       TEXT NOT NULL,
  model             TEXT,
  mode              TEXT NOT NULL DEFAULT 'default',
  scope             TEXT NOT NULL DEFAULT 'none',
  status            TEXT NOT NULL DEFAULT 'running',   -- running | completed | failed
  source            TEXT,                              -- llm | stub
  raw_text          TEXT,
  recommendations   TEXT,                              -- JSON array
  report_markdown   TEXT,
  member_count      INTEGER NOT NULL DEFAULT 0,
  evidence_summary  TEXT,                              -- JSON
  usage             TEXT,                              -- JSON { prompt_tokens, completion_tokens }
  error_message     TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_os_workflow_reviews_workflow
  ON os_workflow_reviews(workflow_id, created_at DESC);
