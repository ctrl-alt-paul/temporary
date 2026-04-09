-- Validation/Playbooks/Prompts OS — Phase 3 evidence layer.
-- Canonical attempt + artifact tables. Additive only — no existing runtime
-- path writes to these tables yet. The os_attempts row is independent of
-- task/deliverable rows so evidence survives reset/reject flows.
-- Spec: docs/validation_playbooks_prompts_os/09-data-model-and-storage.md

CREATE TABLE IF NOT EXISTS os_attempts (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN (
    'task','validation_run','project_chat','idea_chat','scan',
    'manual_work','gate_review','scheduled_job'
  )),
  source_id TEXT,
  project_id TEXT,
  department_id TEXT,
  stage TEXT,
  engine_type TEXT CHECK (engine_type IS NULL OR engine_type IN (
    'openclaw','claude-cli','cursor','manual','system'
  )),
  engine_name TEXT,
  model_used TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN (
    'running','completed','failed','cancelled','partial'
  )),
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  session_ref TEXT,
  summary TEXT,
  failure_reason TEXT,
  cost_usd REAL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_os_attempts_source ON os_attempts(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_os_attempts_project ON os_attempts(project_id);
CREATE INDEX IF NOT EXISTS idx_os_attempts_status ON os_attempts(status);
CREATE INDEX IF NOT EXISTS idx_os_attempts_engine ON os_attempts(engine_type);
CREATE INDEX IF NOT EXISTS idx_os_attempts_started ON os_attempts(started_at);


CREATE TABLE IF NOT EXISTS os_artifacts (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN (
    'session_transcript','jsonl_log','stdout_log','stderr_log',
    'final_message','git_diff','test_report','file_manifest',
    'parser_output','search_results','validation_result','cost_record'
  )),
  storage_type TEXT NOT NULL CHECK (storage_type IN ('db','file','ref')),
  path_or_ref TEXT,
  mime_type TEXT,
  excerpt TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),

  FOREIGN KEY (attempt_id) REFERENCES os_attempts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_os_artifacts_attempt ON os_artifacts(attempt_id);
CREATE INDEX IF NOT EXISTS idx_os_artifacts_type    ON os_artifacts(artifact_type);
