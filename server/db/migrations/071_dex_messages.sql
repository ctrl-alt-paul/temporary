-- Phase D 10a §2 — dex_messages table for Dex HQ chat
-- Stores all messages in Dex HQ sessions (CEO, Dex, system events).
-- plan_json holds structured plans proposed by Dex (Plan tab reads latest).
-- meta_json holds cost, token usage, context rule — same pattern as
-- project_chat_messages.meta_json.
-- Spec: docs/dex/02-dex-hq-ui-spec.md §11, docs/dex/10a-migrations.md

CREATE TABLE IF NOT EXISTS dex_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES dex_sessions(id),
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  plan_json TEXT,
  operation_json TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dex_msg_session ON dex_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_dex_msg_plan ON dex_messages(session_id)
  WHERE plan_json IS NOT NULL;
