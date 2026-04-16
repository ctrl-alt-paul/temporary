-- Phase C 09a §1 — persistent notifications table
-- Replaces the 50-item in-memory buffer. Every event that matters to the CEO
-- lands here with severity, actions, channel delivery state, and deep-link.
-- Spec: docs/dex/06-notifications-rebuild.md §3

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  project_id TEXT REFERENCES projects(id),
  entity_type TEXT,
  entity_id TEXT,
  audit_log_id TEXT REFERENCES audit_log(id),
  actions_json TEXT,
  channels_json TEXT,
  deep_link TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT,
  snooze_until TEXT,
  archived_at TEXT,
  pinned INTEGER DEFAULT 0,
  bundled_into TEXT REFERENCES notifications(id),
  bundle_key TEXT,
  bundle_count INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_notif_unread ON notifications(read_at) WHERE read_at IS NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notif_project ON notifications(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_severity ON notifications(severity, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_bundle ON notifications(bundle_key, created_at) WHERE bundled_into IS NULL;
