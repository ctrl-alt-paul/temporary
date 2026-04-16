-- Phase B 08a §3 — dex_sessions table
-- Created in this migration so that 058 (audit_log ledger extension) can
-- safely reference dex_sessions(id) via FK on its new session_id column.
-- Full session shape lives in spec 02; this is the minimum for FK + ledger
-- linkage. Additional columns (messages, message_count, etc.) added when
-- spec 02 (Dex HQ) implementation lands.
-- Spec: docs/dex/02-dex-hq-ui-spec.md, docs/dex/08a-migrations.md

CREATE TABLE IF NOT EXISTS dex_sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  title TEXT,
  summary TEXT,
  token_in INTEGER DEFAULT 0,
  token_out INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_dex_sessions_project ON dex_sessions(project_id, started_at);
CREATE INDEX IF NOT EXISTS idx_dex_sessions_open ON dex_sessions(ended_at) WHERE ended_at IS NULL;
