-- Phase C 09a §2 — notification preferences (single-user)
-- Controls which channels fire per scope (global/project/event_type/compound),
-- severity floor, quiet hours, subscription level.
-- Spec: docs/dex/06-notifications-rebuild.md §4

CREATE TABLE IF NOT EXISTS notification_preferences (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id),
  event_type TEXT,
  severity_floor TEXT,
  channels_json TEXT NOT NULL,
  muted INTEGER DEFAULT 0,
  subscription_level TEXT,
  quiet_hours_json TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Seed: global default — all channels on, floor at info
INSERT OR IGNORE INTO notification_preferences (id, scope, channels_json, severity_floor)
VALUES (lower(hex(randomblob(16))), 'global', '{"app":true,"telegram":true}', 'info');
