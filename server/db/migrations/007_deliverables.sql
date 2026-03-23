-- Task deliverables: output produced by department agent execution.
-- Each task can have one deliverable (the department's work product).

CREATE TABLE IF NOT EXISTS task_deliverables (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  department_id TEXT,
  content TEXT NOT NULL,              -- the actual deliverable text/markdown
  summary TEXT,                       -- short description of what was produced
  model_used TEXT,                    -- which model produced this
  session_key TEXT,                   -- gateway session used
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending_review',  -- pending_review, approved, rejected, revision_requested
  ceo_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_deliverables_task ON task_deliverables(task_id);
CREATE INDEX IF NOT EXISTS idx_deliverables_project ON task_deliverables(project_id);
CREATE INDEX IF NOT EXISTS idx_deliverables_status ON task_deliverables(status);
