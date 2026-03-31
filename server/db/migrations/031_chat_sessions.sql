-- Phase C: session management + import assessment flag

-- Session metadata for multi-session project chat
CREATE TABLE IF NOT EXISTS project_chat_sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  model_used TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pchat_sessions_project ON project_chat_sessions(project_id);

-- Import assessment flag — triggers auto-analysis when project chat opens
ALTER TABLE projects ADD COLUMN needs_assessment INTEGER NOT NULL DEFAULT 0;
