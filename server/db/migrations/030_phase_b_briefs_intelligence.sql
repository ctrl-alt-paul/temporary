-- Phase B: Brief versioning, code analysis cache, chat model
-- Recreate briefs table with nullable idea_id (allows project-chat briefs without an idea origin)

CREATE TABLE IF NOT EXISTS briefs_new (
  id TEXT PRIMARY KEY,
  idea_id TEXT,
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

INSERT INTO briefs_new SELECT * FROM briefs;
DROP TABLE briefs;
ALTER TABLE briefs_new RENAME TO briefs;

CREATE INDEX IF NOT EXISTS idx_briefs_idea ON briefs(idea_id);
CREATE INDEX IF NOT EXISTS idx_briefs_project ON briefs(project_id);

-- Chat model preference per project (used by Project Chat gateway session)
ALTER TABLE projects ADD COLUMN chat_model TEXT;

-- Analysis cache — stores code analysis results per project scope
CREATE TABLE IF NOT EXISTS project_analysis_cache (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  scope TEXT,
  result TEXT NOT NULL,
  commit_hash TEXT,
  cost_usd REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_analysis_cache_project ON project_analysis_cache(project_id);
