-- Validation/Playbooks/Prompts OS — add `governance` definition_type.
-- Phase 1 follow-up. The original CHECK constraint only allowed
-- playbook|prompt|validation|parser_contract, which forced execution
-- governance systems (work_queue, scheduler, scan_scheduler, …) to be
-- mis-filed as `validation`. This migration relaxes the CHECK and
-- re-classifies any existing seeded scheduler/* rows in place.
--
-- SQLite cannot ALTER a CHECK constraint, so we follow the standard
-- 12-step rebuild: PRAGMA off, create new table, copy + remap rows,
-- drop old, rename new, recreate indexes, PRAGMA on. The remap is
-- key-prefix based so it works on fresh DBs (no rows to remap) and on
-- existing dev DBs alike.

PRAGMA foreign_keys=OFF;

CREATE TABLE os_definitions_new (
  id TEXT PRIMARY KEY,
  definition_type TEXT NOT NULL CHECK (definition_type IN (
    'playbook','prompt','validation','parser_contract','governance'
  )),
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  owner_domain TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  current_version_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO os_definitions_new (
  id, definition_type, key, title, owner_domain, status,
  current_version_id, created_at, updated_at
)
SELECT
  id,
  CASE
    WHEN definition_type = 'validation' AND key LIKE 'scheduler/%'
      THEN 'governance'
    ELSE definition_type
  END,
  key, title, owner_domain, status, current_version_id, created_at, updated_at
FROM os_definitions;

DROP TABLE os_definitions;
ALTER TABLE os_definitions_new RENAME TO os_definitions;

CREATE INDEX IF NOT EXISTS idx_os_def_type ON os_definitions(definition_type);
CREATE INDEX IF NOT EXISTS idx_os_def_status ON os_definitions(status);
CREATE INDEX IF NOT EXISTS idx_os_def_owner ON os_definitions(owner_domain);

PRAGMA foreign_keys=ON;
