-- Phase E — Gloworm 2.3 follow-through. Three pieces:
--   1. Per-project reschedule policy (projects.reschedule_buffer_min,
--      projects.max_reschedule_attempts) — CEO-configurable via Dex HQ
--      Settings → Projects tab (spec §04 §8 extension).
--   2. Per-row reschedule counter (work_queue.reschedule_attempts) —
--      tracks how many times checkPlanGate pushed this row forward
--      before pausing the remainder of the plan.
--   3. Plan rationale mode setting (dex_settings.plan_rationale_mode) —
--      governs whether the planRenderer emits LLM-generated rationale
--      sentences per task. Values: 'off' | 'cached' | 'fresh'.
--      Default 'cached' — LLM call once per novel (role, task_type,
--      tier, signals-hash) combination; most plans reuse prose.
--
-- authority_rules itself (migration 073) already carries the seeds
-- needed — this migration doesn't touch that table. CEO per-project
-- overrides are written from the new Dex HQ Projects tab via
-- /api/dex/authority-rules.

ALTER TABLE projects ADD COLUMN reschedule_buffer_min INTEGER DEFAULT 30;
ALTER TABLE projects ADD COLUMN max_reschedule_attempts INTEGER DEFAULT 2;

ALTER TABLE work_queue ADD COLUMN reschedule_attempts INTEGER DEFAULT 0;

INSERT OR IGNORE INTO dex_settings (key, value_json)
VALUES ('plan_rationale_mode', '"cached"');

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-084-authority-reschedule',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_084',
  'Added per-project reschedule policy + work_queue reschedule counter + plan_rationale_mode setting',
  json_object('migration', '084_authority_and_reschedule_plumbing'),
  datetime('now')
);
