-- Phase E slice 04 — credits forecast + retention.
-- Spec: docs/dex/phase-e/11-credits-attribution.md §4 (retention rollup),
--       docs/dex/phase-e/slice-04-credits.md §5 (acceptance criteria).
--
-- Why: credits_snapshots grows ~130k rows/year at 5-min cadence. Phase E
-- keeps raw rows for 90 days (dex_settings.credits_snapshot_retention_days)
-- and rolls older data into a per-day summary so forecasts for distant
-- future/past times still work without unbounded growth.
--
-- Also seeds credits_plan_risk_pct — the utilisation threshold the
-- draft-plan builder uses to flag a scheduled task as a credits-pressure
-- risk. Default 85 means "flag when the forecast says only 15% remaining
-- at the task's scheduled time". Utilization-high = remaining-low.

CREATE TABLE IF NOT EXISTS credits_daily (
  date TEXT NOT NULL,            -- UTC YYYY-MM-DD
  provider TEXT NOT NULL,
  avg_utilization_pct REAL,
  min_utilization_pct REAL,
  max_utilization_pct REAL,
  total_cost_usd REAL,
  snapshots_counted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, provider)
);

CREATE INDEX IF NOT EXISTS idx_credits_daily_provider_date
  ON credits_daily (provider, date);

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('credits_plan_risk_pct', '85');

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-086-credits-daily-rollup',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_086',
  'Added credits_daily rollup table and seeded credits_plan_risk_pct=85 (phase-e slice 04).',
  json_object('migration', '086_credits_daily_rollup'),
  datetime('now')
);
