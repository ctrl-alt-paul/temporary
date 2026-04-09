-- Validation/Playbooks/Prompts OS — Phase 3 structured validation results.
-- Spec: docs/validation_playbooks_prompts_os/09-data-model-and-storage.md (§7)
--
-- Multiple validation results per attempt are allowed (different validation
-- definitions may review the same attempt). Cascade-deletes with the parent
-- attempt; deleting a validation definition is RESTRICTed because results
-- carry an audit trail that must outlive ad-hoc cleanup.

CREATE TABLE IF NOT EXISTS os_validation_results (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  validation_definition_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('passed','failed','partial','not_evaluable')),
  classification TEXT CHECK (classification IS NULL OR classification IN (
    'execution_issue','playbook_gap','validation_gap','prompt_gap','infra_issue'
  )),
  alignment_score REAL,
  confidence_score REAL,
  summary TEXT,
  deviations_json TEXT,
  missing_evidence_json TEXT,
  recommended_action_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),

  FOREIGN KEY (attempt_id) REFERENCES os_attempts(id) ON DELETE CASCADE,
  FOREIGN KEY (validation_definition_id) REFERENCES os_definitions(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_os_vr_attempt        ON os_validation_results(attempt_id);
CREATE INDEX IF NOT EXISTS idx_os_vr_definition     ON os_validation_results(validation_definition_id);
CREATE INDEX IF NOT EXISTS idx_os_vr_status         ON os_validation_results(status);
CREATE INDEX IF NOT EXISTS idx_os_vr_classification ON os_validation_results(classification);
CREATE INDEX IF NOT EXISTS idx_os_vr_created        ON os_validation_results(created_at);
