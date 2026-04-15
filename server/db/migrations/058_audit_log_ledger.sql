-- Phase B 08a §4 — audit_log ledger extension
-- Adds 13 nullable columns + 4 indexes to turn audit_log into the Dex
-- action ledger. Existing logAudit() callsites stay compatible because every
-- new column is nullable. FK columns are TEXT because audit_log.id and
-- dex_sessions.id are both TEXT UUIDs.
-- Spec: docs/dex/04-tools-and-ledger.md §3.1

ALTER TABLE audit_log ADD COLUMN actor TEXT;
ALTER TABLE audit_log ADD COLUMN tool_name TEXT;
ALTER TABLE audit_log ADD COLUMN input_json TEXT;
ALTER TABLE audit_log ADD COLUMN output_json TEXT;
ALTER TABLE audit_log ADD COLUMN before_snapshot TEXT;
ALTER TABLE audit_log ADD COLUMN after_snapshot TEXT;
ALTER TABLE audit_log ADD COLUMN compensating_action TEXT;
ALTER TABLE audit_log ADD COLUMN parent_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_by_action_id TEXT REFERENCES audit_log(id);
ALTER TABLE audit_log ADD COLUMN reverted_at TEXT;
ALTER TABLE audit_log ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_log ADD COLUMN session_id TEXT REFERENCES dex_sessions(id);
ALTER TABLE audit_log ADD COLUMN severity TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_parent ON audit_log(parent_action_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor);
CREATE INDEX IF NOT EXISTS idx_audit_tool ON audit_log(tool_name);
CREATE INDEX IF NOT EXISTS idx_audit_reverted ON audit_log(reverted_by_action_id) WHERE reverted_by_action_id IS NOT NULL;
