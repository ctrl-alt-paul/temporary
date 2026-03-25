-- Per-project, per-stage overrides for model and approval mode
CREATE TABLE IF NOT EXISTS project_stage_settings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  model_override TEXT,
  approval_mode TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  UNIQUE(project_id, stage)
);

CREATE INDEX IF NOT EXISTS idx_pss_project ON project_stage_settings(project_id);
