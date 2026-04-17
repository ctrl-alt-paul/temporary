-- Phase E §10 §3 — extend proposals.type and proposals.status to accept
-- Dex-driven kinds (ps_improvement, project_issue, project_enhancement,
-- research, refactor) and the 'split' status used by splitProposal.
--
-- SQLite cannot ALTER an existing CHECK constraint, so this migration
-- recreates the proposals table with the wider enums. The application
-- layer (proposalService.VALID_TYPES / VALID_SOURCES) is the primary
-- source of truth — the DB-level CHECK stays as a defence-in-depth line.
--
-- Preserves every column added by migrations 034, 035, 075. Keeps all
-- indexes. Foreign keys are re-declared on the new table.
-- Spec: docs/dex/phase-e/10-dex-proposals.md §3,
--       docs/dex/phase-e/12-migration-rollout.md §1.

PRAGMA foreign_keys = OFF;

CREATE TABLE proposals_new (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN (
    'new_product', 'market_gap', 'feature', 'improvement',
    'ps_improvement', 'project_issue', 'project_enhancement', 'research', 'refactor'
  )),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'approved', 'rejected', 'shelved', 'merged', 'split', 'closed_after_chat'
  )),
  source TEXT NOT NULL,
  signal_strength TEXT DEFAULT 'moderate' CHECK (signal_strength IN ('weak', 'moderate', 'strong')),
  summary TEXT NOT NULL,
  evidence_json TEXT,
  analysis_json TEXT,
  target_project_id TEXT,
  target_idea_id TEXT,
  recommendation TEXT CHECK (recommendation IN ('explore', 'build', 'watch', 'skip')),
  recommendation_rationale TEXT,
  estimated_effort TEXT CHECK (estimated_effort IN ('small', 'medium', 'large')),
  scan_run_id TEXT,
  merged_into_id TEXT,
  merged_from_ids TEXT,
  ceo_notes TEXT,
  validation_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  model_used TEXT,
  similar_to_json TEXT,
  FOREIGN KEY (target_project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (target_idea_id) REFERENCES ideas(id) ON DELETE SET NULL,
  FOREIGN KEY (scan_run_id) REFERENCES scan_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (merged_into_id) REFERENCES proposals(id) ON DELETE SET NULL
);

INSERT INTO proposals_new (
  id, title, type, status, source, signal_strength, summary,
  evidence_json, analysis_json, target_project_id, target_idea_id,
  recommendation, recommendation_rationale, estimated_effort,
  scan_run_id, merged_into_id, merged_from_ids, ceo_notes,
  validation_id, created_at, reviewed_at, model_used, similar_to_json
)
SELECT
  id, title, type, status, source, signal_strength, summary,
  evidence_json, analysis_json, target_project_id, target_idea_id,
  recommendation, recommendation_rationale, estimated_effort,
  scan_run_id, merged_into_id, merged_from_ids, ceo_notes,
  validation_id, created_at, reviewed_at, model_used, similar_to_json
FROM proposals;

DROP TABLE proposals;
ALTER TABLE proposals_new RENAME TO proposals;

CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
CREATE INDEX IF NOT EXISTS idx_proposals_type ON proposals(type);
CREATE INDEX IF NOT EXISTS idx_proposals_scan_run ON proposals(scan_run_id);
CREATE INDEX IF NOT EXISTS idx_proposals_target_project ON proposals(target_project_id);

PRAGMA foreign_keys = ON;
