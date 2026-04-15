-- Phase B 08a §4a — dex_project_notes
-- Append-only markdown notes Dex keeps per project (decisions, observations,
-- context to remember across sessions). Pulled forward from spec 02 because
-- 08f's Dex memory endpoints need it for supervised mode.
-- Spec: docs/dex/04-tools-and-ledger.md §2.10, docs/dex/08f-must-build-endpoints.md

CREATE TABLE IF NOT EXISTS dex_project_notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  body TEXT NOT NULL,
  compacted_from_ids TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dex_pnotes_project ON dex_project_notes(project_id, created_at);
