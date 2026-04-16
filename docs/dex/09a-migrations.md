# 09a — Migrations

**Scope:** Migrations 067 (`notifications`) and 068 (`notification_preferences`). Schema matches spec 06 §3–4 with TEXT UUID primary keys (PS convention) and corrected FK types (per Phase B drift fix).

---

## 1. Migration 067 — `notifications`

```sql
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,                -- 'info' | 'warn' | 'error' | 'critical'
  title TEXT NOT NULL,
  body TEXT,
  project_id TEXT REFERENCES projects(id),
  entity_type TEXT,
  entity_id TEXT,
  audit_log_id TEXT REFERENCES audit_log(id),
  actions_json TEXT,                     -- [{key, label, payload, confirm?}]
  channels_json TEXT,                    -- {app:'delivered', telegram:'delivered'|'failed'|'muted'|'quiet_hours'}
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
```

Retention: 90 days active + `archived_at IS NOT NULL` cold storage. Pinned rows survive pruning. Daily pruner (existing `ledgerPruner` pattern) deletes un-pinned rows older than 1 year.

## 2. Migration 068 — `notification_preferences`

```sql
CREATE TABLE IF NOT EXISTS notification_preferences (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,                   -- 'global' | 'project' | 'event_type' | 'compound'
  project_id TEXT REFERENCES projects(id),
  event_type TEXT,
  severity_floor TEXT,                   -- 'info' | 'warn' | 'error' | 'critical'
  channels_json TEXT NOT NULL,           -- {app: true, telegram: true}
  muted INTEGER DEFAULT 0,
  subscription_level TEXT,               -- 'silent' | 'normal' | 'loud' | 'muted'
  quiet_hours_json TEXT,                 -- {start:'22:00', end:'07:00', tz:'Australia/Brisbane', critical_overrides:true}
  updated_at TEXT DEFAULT (datetime('now'))
);
```

Seed: one global default row `{ scope:'global', channels_json:'{"app":true,"telegram":true}', severity_floor:'info' }`.

## 3. Rollback

067: `DROP TABLE notifications;`
068: `DROP TABLE notification_preferences;`

Both clean — no other tables reference them at creation time.
