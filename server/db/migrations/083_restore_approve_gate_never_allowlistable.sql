-- Revert migration 081. Per spec 05 §9 + 08h §3.1, `approve_gate` is
-- explicitly never-allowlistable — gate advancement always requires CEO
-- approval, regardless of autonomy mode. My earlier change (Gloworm 2.1
-- retro) removed it in response to CEO feedback, but after re-reading the
-- specs the CEO agreed that was a drift. Restore it to never_allowlistable
-- so no danger-zone grant can blanket-auto gate advances.
--
-- The per-project grants of approve_gate / approve_deliverable that were
-- written while the allowlist incorrectly accepted them remain in the JSON
-- (harmless — the never_allowlistable list is checked first and wins), and
-- the UI no longer surfaces toggles for those keys, so they can't be
-- re-enabled. A future migration can purge them if we add a cleanup pass.

UPDATE dex_settings
SET value_json = json_set(
  value_json,
  '$.never_allowlistable',
  json_array('approve_gate', 'send_back_stage')
)
WHERE key = 'danger_zone_allowlist'
  AND json_extract(value_json, '$.never_allowlistable') NOT LIKE '%approve_gate%';

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-083-restore-approve-gate',
  'SERVICE_CONFIG_UPDATED',
  'dex_setting',
  'danger_zone_allowlist',
  'Restored approve_gate to never_allowlistable per spec 05 §9 + 08h §3.1.',
  json_object('migration', '083_restore_approve_gate_never_allowlistable'),
  datetime('now')
);
