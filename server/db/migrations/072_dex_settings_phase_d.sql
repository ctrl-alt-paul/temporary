-- Phase D 10a §3 — seed dex_settings keys for Dex HQ
-- Populates all configurable values that are currently hardcoded in services.
-- INSERT OR IGNORE ensures existing keys from prior migrations are untouched.
-- Spec: docs/dex/02-dex-hq-ui-spec.md §9.3, docs/dex/10a-migrations.md

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  -- General
  ('default_autonomy_mode', '"manual"'),
  ('global_concurrency_cap', '2'),
  ('default_timezone', '"Australia/Brisbane"'),
  -- Agents / Dex HQ chat
  ('dex_chat_engine', '"openclaw"'),
  ('dex_chat_model', 'null'),
  ('dex_global_project_path', 'null'),
  -- Notifications
  ('notification_bundle_window_min', '5'),
  ('notification_poll_unread_sec', '5'),
  ('notification_poll_full_sec', '30'),
  ('notification_poll_active_sec', '2'),
  -- Escalation
  ('escalation_routing', '{"hard":["pulse","approval","telegram","chat"],"soft":["pulse","approval"],"info":["activity"]}'),
  -- Heartbeat
  ('heartbeat_event_poll_sec', '5'),
  ('heartbeat_stall_scan_min', '60'),
  ('heartbeat_reconcile_min', '5'),
  -- Memory
  ('session_summarisation_threshold', '10000'),
  ('notes_compaction_cadence_hours', '24'),
  -- Budget
  ('credits_snapshot_cadence_min', '5'),
  ('budget_warn_pct', '70'),
  ('budget_throttle_pct', '85'),
  ('budget_stop_pct', '95'),
  -- Personality
  ('personality_tone', '"neutral"'),
  ('personality_verbosity', '"normal"'),
  ('personality_proactive', '"normal"'),
  -- Persona
  ('persona_prompt', 'null'),
  ('persona_prompt_history', '[]'),
  -- Quiet hours
  ('quiet_hours_json', 'null'),
  ('quiet_hours_critical_override', 'true'),
  -- Stale credits thresholds
  ('stale_credits_scale_30m', '30'),
  ('stale_credits_scale_2h', '120'),
  -- Daily digest
  ('daily_digest_time', '"07:00"'),
  ('daily_digest_timezone', '"Australia/Brisbane"');
