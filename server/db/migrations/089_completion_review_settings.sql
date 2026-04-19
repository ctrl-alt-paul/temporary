-- Slice 06 — completion-review hook settings.
-- Spec: docs/dex/phase-e/slice-06-completion-hook.md §5,
--       docs/dex/phase-e/10-dex-proposals.md §5.6.
--
-- Two knobs:
--
-- 1. completion_review_expiry_hours (default 24)
--    A CEO who comes back the next day shouldn't trigger a review of a
--    project they've mentally moved on from. The intent parser only
--    resolves "yes"/"do it" to review_project when a COMPLETION_REVIEW_
--    OFFERED audit exists AND its timestamp is within this window.
--
-- 2. completion_review_cadence_dedup_hours (default 0 = off)
--    Placeholder for slice 8 (autonomous cadence reviews). Once that
--    slice lands, the completion hook skips the offer when a cadence
--    review ran for the same project within N hours. 0 disables the
--    check — the hook always offers, regardless of cadence reviews.
--
-- Both seeded INSERT OR IGNORE so existing overrides (when the CEO has
-- tuned these via the settings UI) survive re-running.

INSERT OR IGNORE INTO dex_settings (key, value_json) VALUES
  ('completion_review_expiry_hours', '24'),
  ('completion_review_cadence_dedup_hours', '0');

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-089-completion-review-settings',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_089',
  'Seeded completion-review hook knobs (expiry_hours, cadence_dedup_hours). Slice 06.',
  json_object('migration', '089_completion_review_settings'),
  datetime('now')
);
