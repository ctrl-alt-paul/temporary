-- Slice 06.5 follow-up — flip smoke engine default from codex CLI to openclaw.
--
-- Codex CLI is not wired up correctly for project tasks in this workspace
-- (noted in docs/dex/phase-e/open-questions.md #4). Until that's fixed,
-- point the smoke at the openclaw gateway instead — same gpt-5.4 model,
-- different engine layer.
--
-- Preserves any CEO-set override on the engine key (only flips the default
-- 'codex' value seeded by migration 091). Model stays at gpt-5.4.

UPDATE dex_settings
   SET value_json = '"openclaw"'
 WHERE key = 'e2e_smoke_engine'
   AND value_json = '"codex"';

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-092-e2e-smoke-engine-openclaw',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_092',
  'Flipped E2E smoke engine default to openclaw (codex CLI not wired for project tasks yet).',
  json_object('migration', '092_e2e_smoke_engine_openclaw'),
  datetime('now')
);
