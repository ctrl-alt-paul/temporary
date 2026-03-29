-- Dex review storage for project analytics
CREATE TABLE IF NOT EXISTS project_reviews (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  scorecard_json TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  assessment TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(project_id)
);
