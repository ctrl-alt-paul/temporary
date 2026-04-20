-- Slice 06.5 follow-up — pin smoke harness tasks to a specific engine + model.
--
-- Background: the orphan `e2e_smoke_model` setting from migration 090 was
-- never consumed by e2eSmokeService.js, so every smoke run fell back to
-- whatever the tier resolver picked (in practice: openclaw + null, per the
-- engine-drift bug). CEO wants the smoke to exercise Codex CLI + gpt-5.4.
--
-- Two settings drive the pin:
--   e2e_smoke_engine  (default 'codex')  — UPDATE on tasks.engine_override
--   e2e_smoke_model   (default 'gpt-5.4') — UPDATE on tasks.model_override
--
-- The harness applies them to every task in the smoke project (initial spec
-- task AND mid-flight tasks materialised after TASK_PLAN parsing), idempotent
-- via WHERE engine_override IS NULL so CEO-set overrides on specific tasks
-- are preserved.
--
-- For 090's model seed: only flip 'sonnet' → 'gpt-5.4'. If the CEO already
-- customised the value, leave it alone.

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('e2e_smoke_engine', '"codex"');

UPDATE dex_settings
   SET value_json = '"gpt-5.4"'
 WHERE key = 'e2e_smoke_model'
   AND value_json = '"sonnet"';

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-091-e2e-smoke-engine-pin',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_091',
  'Pinned E2E smoke harness to codex + gpt-5.4 by default. Slice 06.5 follow-up.',
  json_object('migration', '091_e2e_smoke_engine_pin'),
  datetime('now')
);
