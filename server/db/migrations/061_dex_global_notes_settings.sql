-- Phase B 08a §4b — dex_global_notes + projects.dex_autonomy_mode + dex_settings
-- Three changes bundled because they all support Dex-wide state in Phase B.
--   1. dex_global_notes — non-project-scoped notes (PS-platform observations,
--      cross-project patterns).
--   2. projects.dex_autonomy_mode — the per-project Dex mode (manual/supervised/
--      autonomous/continuous). Defaults manual so existing projects unchanged.
--   3. dex_settings — small JSON KV store for Dex-wide flags. runtime_config in
--      this repo is a projects column, not a KV table, so Phase B introduces
--      its own.
-- Spec: docs/dex/08a-migrations.md §4b, docs/dex/08h-stop-and-safety.md §2

CREATE TABLE IF NOT EXISTS dex_global_notes (
  id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  compacted_from_ids TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dex_gnotes_time ON dex_global_notes(created_at);

ALTER TABLE projects ADD COLUMN dex_autonomy_mode TEXT NOT NULL DEFAULT 'manual';

CREATE TABLE IF NOT EXISTS dex_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('dex_state', 'null'),
  ('ledger_retention_days', '90'),
  ('budget_gate_bootstrap_days', '7'),
  ('danger_zone_allowlist',
    '{"global":{"delete_task":false,"reset_task":false,"publish_definition_version":false,"revert_definition":false,"approve_proposal":false,"create_project_from_brief":false},"projects":{},"never_allowlistable":["approve_gate","send_back_stage"]}');
