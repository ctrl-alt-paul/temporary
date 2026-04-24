-- Phase 3c / L9 #004 — stop forcing Telegram on every unmasked event.
-- The global notification_preferences row was seeded by migration 068 with
-- channels_json='{"app":true,"telegram":true}'. notificationDispatcher
-- resolvePreference() falls back to this row when no event_type-scoped or
-- project-scoped row matches, and the channel merge at lines 164-170 prefers
-- the pref's value over the rule default — so every event that slipped past
-- the 15 opt-out event_type rows got telegram forced on.
--
-- Blank the channels_json so rule defaults win. Keep the row for its
-- severity_floor + quiet_hours_json (consumed by notificationDispatcher.js:342
-- and notifications/quietHoursUtil.js:53).

UPDATE notification_preferences
   SET channels_json = '{}',
       updated_at    = datetime('now')
 WHERE scope = 'global';

-- Also seed publishing config for the new publish_static_site toolbelt tool
-- (committed in slice-l9 commit #1). Keys live in dex_settings per CEO
-- "no hardcoded business values" rule.
INSERT OR IGNORE INTO dex_settings (key, value_json, updated_at) VALUES
  ('publish_static_site.binary',         json('"here-now"'), datetime('now')),
  ('publish_static_site.default_client', json('"openclaw"'), datetime('now')),
  ('publish_static_site.timeout_sec',    json('60'),         datetime('now'));

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-097-notif-prefs-global-clear',
  'SERVICE_CONFIG_UPDATED', 'schema', 'migration_097',
  'Blanked global notification_preferences.channels_json; rule defaults now win. Seeded publish_static_site config.',
  json_object('migration', '097_notification_prefs_global_channels_clear'),
  datetime('now')
);
