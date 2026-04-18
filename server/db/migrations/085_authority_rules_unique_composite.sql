-- Phase E slice 02 — enforce idempotent upsert on authority_rules by
-- composite key (scope, project_id, role, action). The Dex HQ Projects tab
-- writes one row per (project, role, action) toggle; without a unique index
-- we'd accumulate duplicates if the route ever raced. SQLite unique indexes
-- treat NULL values as distinct, so we COALESCE the nullable columns
-- (project_id, role) into empty-string sentinels inside the index expression
-- so NULLs participate in uniqueness.
--
-- Pre-existing seed rules from migration 073 are already unique by composite
-- key; the dedupe step below is a safety net only.

-- Collapse any duplicates left behind by earlier drafts: keep the most
-- recently updated row for each composite key.
DELETE FROM authority_rules
WHERE id NOT IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY scope, COALESCE(project_id, ''), COALESCE(role, ''), action
      ORDER BY updated_at DESC, id ASC
    ) AS rn
    FROM authority_rules
  ) ranked
  WHERE rn = 1
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_authority_rules_composite
  ON authority_rules (scope, COALESCE(project_id, ''), COALESCE(role, ''), action);

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-085-authority-unique-composite',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_085',
  'Added unique composite index on authority_rules(scope, project_id, role, action) for idempotent upsert.',
  json_object('migration', '085_authority_rules_unique_composite'),
  datetime('now')
);
