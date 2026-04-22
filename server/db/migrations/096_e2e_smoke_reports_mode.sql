-- Phase 3a follow-up — E2E smoke harness reports_mode knob.
-- Context: Phase 3a shipped `projects.reports_mode` resolver wiring, but the
-- smoke harness creates its project via createProjectFromBrief + updateField
-- before CEO has a chance to open the Reports pill. Without a knob here the
-- smoke project falls through to the NULL→final_only default, defeating the
-- point of exercising the new every_stage path on every smoke run.
--
-- e2e_smoke_reports_mode (default 'every_stage')
--   Applied by e2eSmokeService.createSmokeProject as the project is being
--   set up. Values match projects.reports_mode:
--     'final_only'  — legacy launch→maintain-only completion report
--     'every_stage' — stage report on every intermediate gate + final report
--     'off'         — no completion/stage reports at all
--   The dex_settings row is INSERT OR IGNORE so CEO overrides survive
--   re-running migrations.

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('e2e_smoke_reports_mode', '"every_stage"');

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-096-e2e-smoke-reports-mode',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_096',
  'Seeded e2e_smoke_reports_mode (default every_stage) for Phase 3a smoke coverage.',
  json_object('migration', '096_e2e_smoke_reports_mode'),
  datetime('now')
);
