-- Validation/Playbooks/Prompts OS — Phase 1 foundation tables.
-- Additive only: no existing runtime path reads from these tables yet.
-- Spec: docs/validation_playbooks_prompts_os/09-data-model-and-storage.md

CREATE TABLE IF NOT EXISTS os_definitions (
  id TEXT PRIMARY KEY,
  definition_type TEXT NOT NULL CHECK (definition_type IN ('playbook', 'prompt', 'validation', 'parser_contract')),
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  owner_domain TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  current_version_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_os_def_type ON os_definitions(definition_type);
CREATE INDEX IF NOT EXISTS idx_os_def_status ON os_definitions(status);
CREATE INDEX IF NOT EXISTS idx_os_def_owner ON os_definitions(owner_domain);


CREATE TABLE IF NOT EXISTS os_definition_versions (
  id TEXT PRIMARY KEY,
  definition_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  content_format TEXT NOT NULL CHECK (content_format IN ('markdown', 'json', 'text')),
  content_body TEXT NOT NULL,
  metadata_json TEXT,
  change_summary TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,

  FOREIGN KEY (definition_id) REFERENCES os_definitions(id) ON DELETE CASCADE,
  UNIQUE (definition_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_os_defver_def ON os_definition_versions(definition_id);
CREATE INDEX IF NOT EXISTS idx_os_defver_published ON os_definition_versions(published_at);


CREATE TABLE IF NOT EXISTS os_bindings (
  id TEXT PRIMARY KEY,
  definition_id TEXT NOT NULL,
  binding_type TEXT NOT NULL CHECK (binding_type IN (
    'task_execution', 'project_chat', 'ideas_lab', 'market_validation',
    'gate', 'manual_work', 'qa'
  )),
  department_id TEXT,
  stage TEXT,
  task_type TEXT,
  runtime_type TEXT,
  engine_type TEXT,
  project_id TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),

  FOREIGN KEY (definition_id) REFERENCES os_definitions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_os_bind_def ON os_bindings(definition_id);
CREATE INDEX IF NOT EXISTS idx_os_bind_type ON os_bindings(binding_type);
CREATE INDEX IF NOT EXISTS idx_os_bind_active ON os_bindings(active);
CREATE INDEX IF NOT EXISTS idx_os_bind_scope ON os_bindings(department_id, stage, task_type);
CREATE INDEX IF NOT EXISTS idx_os_bind_project ON os_bindings(project_id);


CREATE TABLE IF NOT EXISTS os_parser_contracts (
  id TEXT PRIMARY KEY,
  definition_id TEXT NOT NULL,
  contract_key TEXT NOT NULL,
  marker_format TEXT,
  pattern TEXT,
  schema_json TEXT,
  failure_protocol_json TEXT,
  side_effects_json TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),

  FOREIGN KEY (definition_id) REFERENCES os_definitions(id) ON DELETE CASCADE
);

-- contract_key unique among active rows; deactivated rows may share a key.
CREATE UNIQUE INDEX IF NOT EXISTS idx_os_contract_key_active
  ON os_parser_contracts(contract_key) WHERE active = 1;
CREATE INDEX IF NOT EXISTS idx_os_contract_def ON os_parser_contracts(definition_id);
