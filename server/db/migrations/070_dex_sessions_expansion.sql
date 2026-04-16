-- Phase D 10a §1 — expand dex_sessions for Dex HQ chat
-- Adds columns needed by the Dex HQ session model: type classification,
-- CLI session resumption, per-session engine/model, archive flag, last active.
-- Existing rows (created by Phase B ledger) are backfilled as type='system'
-- so they don't appear in the chat session sidebar.
-- Note: SQLite ALTER TABLE ADD COLUMN does not support CHECK constraints,
-- so type validation is enforced at the application layer.
-- Spec: docs/dex/02-dex-hq-ui-spec.md §3, docs/dex/10a-migrations.md

ALTER TABLE dex_sessions ADD COLUMN type TEXT NOT NULL DEFAULT 'global';
ALTER TABLE dex_sessions ADD COLUMN cli_session_id TEXT;
ALTER TABLE dex_sessions ADD COLUMN engine TEXT;
ALTER TABLE dex_sessions ADD COLUMN model TEXT;
ALTER TABLE dex_sessions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dex_sessions ADD COLUMN last_active_at TEXT;

-- Backfill: existing rows are internal ledger tracking, not chat sessions
UPDATE dex_sessions SET type = 'system' WHERE type = 'global';

CREATE INDEX IF NOT EXISTS idx_dex_sessions_type ON dex_sessions(type, archived);
