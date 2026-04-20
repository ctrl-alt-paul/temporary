-- Phase E §08 + §11 — per-project autonomy knobs, reviewer stub, cost rollups,
-- brief-signal cache, timezone consolidation.
-- Spec: docs/dex/phase-e/08-monitor-hygiene.md §5 + §7.3,
--       docs/dex/phase-e/11-credits-attribution.md (§11 pre-wiring),
--       docs/dex/phase-e/03-tier-resolution.md §13 (brief_signals_json),
--       docs/dex/phase-e/12-migration-rollout.md §1.

-- Step 1 - per-project autonomy shape (§08 §5).
-- Falls back to legacy dex_autonomy_mode when null (backcompat per §12 §7).
ALTER TABLE projects ADD COLUMN autonomy_json TEXT;

-- Step 2 - coding-standards strictness hook (§06 pre-wiring).
-- Default 'strict' per §06 §1; feature-flagged behaviour lives in app code.
ALTER TABLE projects ADD COLUMN coding_standards_mode TEXT NOT NULL DEFAULT 'strict';

-- Step 3 - cost rollup columns used by the completion report (§04 §7).
-- Updated by an aggregator that sums task_run_attempts.cost_usd periodically.
ALTER TABLE projects ADD COLUMN total_cost_usd REAL NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN cost_updated_at TEXT;

-- Step 4 - regex-scanned brief signals cache (§03 §4).
-- Populated on brief approval; tier resolver reads from here instead of
-- re-scanning projects.tech_stack every dispatch.
ALTER TABLE projects ADD COLUMN brief_signals_json TEXT;

-- Step 5 - reviewer stub columns on task_deliverables (§08 §7.3).
-- Columns only; invocation deferred to Phase F.
ALTER TABLE task_deliverables ADD COLUMN reviewer_model TEXT;
ALTER TABLE task_deliverables ADD COLUMN reviewer_report TEXT;

-- Step 6 - validator results blob (§06 pre-wiring).
-- Populated by post-run validators; shape defined by the validator module.
ALTER TABLE task_deliverables ADD COLUMN validator_results_json TEXT;

-- Step 7 - consolidate timezone to a single setting (§05 §8, §07 §4).
-- daily_digest_timezone removed; default_timezone already exists in seed 072.
-- Migration guards against data loss: if the legacy key differs from the
-- current default_timezone, log the old value as an audit row before drop.
INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
  SELECT
    'mig-076-digest-tz',
    'SERVICE_CONFIG_CREATED',
    'dex_setting',
    'daily_digest_timezone',
    'Removed daily_digest_timezone key; default_timezone is now the single source.',
    json_object(
      'removed_key', 'daily_digest_timezone',
      'removed_value', (SELECT value_json FROM dex_settings WHERE key = 'daily_digest_timezone'),
      'kept_key', 'default_timezone',
      'kept_value', (SELECT value_json FROM dex_settings WHERE key = 'default_timezone')
    ),
    datetime('now')
  WHERE EXISTS (SELECT 1 FROM dex_settings WHERE key = 'daily_digest_timezone');

DELETE FROM dex_settings WHERE key = 'daily_digest_timezone';

-- Step 8 - new Phase E dex_settings seeds (§03 §7.1 thresholds + §08 monitor registry).
-- INSERT OR IGNORE: existing overrides untouched.
INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('quality_floor_paused_retry_min', '30'),
  ('credits_healthy_pct', '10'),
  ('credits_warn_pct', '5'),
  ('credits_pause_pct', '1'),
  ('auto_review_cadence_days', '0'),
  ('auto_ps_audit_cadence_days', '7'),
  ('auto_validate_top_research', 'false'),
  ('validator_max_retries', '3'),
  ('credits_snapshot_retention_days', '90'),
  ('monitor_scaffold_excluded_stages', '["grow","maintain"]'),
  ('monitor_scaffold_backoff_base_min', '5'),
  ('monitor_scaffold_max_backoff_hours', '24'),
  ('min_viable_tier_defaults_json',
    '{"stride":{"feature":2,"integration":2,"scaffolding":3,"readme":3},'
    || '"knox":{"scaffolding":3,"integration":2,"feature":2},'
    || '"nova":{"feature":2,"wireframe":2},'
    || '"stitch":{"wireframe":2,"feature":3},'
    || '"rift":{"feature":3,"integration":2},'
    || '"echo":{"launch":3,"assessment":3,"readme":3}}');
