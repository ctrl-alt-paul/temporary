-- Briefs: generated from Ideas Lab canvas, versioned per project
CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  idea_id TEXT NOT NULL,
  project_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT,
  approved_by TEXT,
  FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_briefs_idea ON briefs(idea_id);
CREATE INDEX IF NOT EXISTS idx_briefs_project ON briefs(project_id);
