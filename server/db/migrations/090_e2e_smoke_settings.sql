-- Slice 06.5 — E2E smoke harness settings.
-- Spec: docs/dex/phase-e/slice-06.5-e2e-harness.md §5b.
--
-- Five knobs, all INSERT OR IGNORE so CEO overrides survive re-running:
--
-- 1. e2e_smoke_max_cost_usd (default 10)
--    Hard cost cap. Harness polls task_run_attempts.cost_usd for the
--    smoke project; aborts when sum exceeds this value. Keeps a stuck
--    run from bleeding dollars.
--
-- 2. e2e_smoke_max_wait_min (default 90)
--    Total runtime cap. Abort on runtime > N minutes, regardless of
--    what state the run is in.
--
-- 3. e2e_smoke_event_poll_sec (default 3)
--    Event loop poll interval. 3s is fast enough to feel responsive
--    without hammering the DB. Lower for tighter dev loops; higher
--    for reduced CPU when running in the background.
--
-- 4. e2e_smoke_per_event_timeout_min (default 10)
--    Max wait between expected events. If the state machine expects
--    a DELIVERABLE_CREATED or PROJECT_COMPLETED and it doesn't fire
--    within this window, the run aborts as "stuck".
--
-- 5. e2e_smoke_model (default 'sonnet')
--    LLM tier the harness prefers for specialist calls. Settings the
--    tier resolver will still honour role-floor caps and budget gate,
--    this is just a starting-point hint.

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('e2e_smoke_max_cost_usd', '10'),
  ('e2e_smoke_max_wait_min', '90'),
  ('e2e_smoke_event_poll_sec', '3'),
  ('e2e_smoke_per_event_timeout_min', '10'),
  ('e2e_smoke_model', '"sonnet"');

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-090-e2e-smoke-settings',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_090',
  'Seeded E2E smoke harness knobs (cost/time/poll/timeout/model). Slice 06.5.',
  json_object('migration', '090_e2e_smoke_settings'),
  datetime('now')
);
