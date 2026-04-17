-- Phase E post-Gloworm governance fix: remove `approve_gate` from the
-- danger-zone `never_allowlistable` list so CEOs can opt in to auto-gate
-- approval per project. `send_back_stage` stays never-allowlistable.
--
-- Three-state stage approval_mode ('force_manual') remains the hard
-- override; even an allowlisted approve_gate is blocked on a force_manual
-- stage.

UPDATE dex_settings
SET value_json = json_set(
  value_json,
  '$.never_allowlistable',
  json_array('send_back_stage')
)
WHERE key = 'danger_zone_allowlist'
  AND json_extract(value_json, '$.never_allowlistable') LIKE '%approve_gate%';

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-081-allowlist-approve-gate',
  'SERVICE_CONFIG_UPDATED',
  'dex_setting',
  'danger_zone_allowlist',
  'approve_gate removed from never_allowlistable (CEOs can opt in per project)',
  json_object('migration', '081_allowlist_approve_gate'),
  datetime('now')
);
