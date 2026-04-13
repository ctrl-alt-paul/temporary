-- Per-surface settings for chat context injection (Ideas Lab, Project Chat).
-- Controls how often full context vs gap-line-only is injected into CLI/OC turns.
CREATE TABLE IF NOT EXISTS chat_surface_settings (
  id TEXT PRIMARY KEY,
  surface_type TEXT NOT NULL,           -- 'ideas' or 'project'
  surface_id TEXT NOT NULL,             -- idea_id or project_id
  threshold_hours REAL NOT NULL DEFAULT 1.0,    -- Rule 4: resume gap before full re-injection
  turn_refresh_count INTEGER NOT NULL DEFAULT 15, -- Rule 5: turns between periodic refreshes
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(surface_type, surface_id)
);

CREATE INDEX IF NOT EXISTS idx_css_surface ON chat_surface_settings(surface_type, surface_id);
