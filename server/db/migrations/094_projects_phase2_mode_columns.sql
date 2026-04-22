-- Phase 2 P2a — per-project reports + QA-block mode columns for ProjectSettingsPanel.
-- Notifications use notification_preferences rows (Decision A2); no new column there.
-- NULL preserves today's behaviour; Phase 3 sub-slices wire consumer-side:
--   reports_mode    → gateService.js:138 (closes #012).
--   qa_block_mode   → qaBugRoutingService.routeQaRecommendation (closes #001b residual).
-- Spec: docs/dex/phase-2-projects-settings/06-backend-contract.md §Migration.

ALTER TABLE projects ADD COLUMN reports_mode TEXT NULL;
ALTER TABLE projects ADD COLUMN qa_block_mode TEXT NULL;

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-094-projects-phase2-mode-columns',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_094',
  'Added nullable reports_mode + qa_block_mode columns on projects for Phase 2 ProjectSettingsPanel.',
  json_object('migration', '094_projects_phase2_mode_columns'),
  datetime('now')
);
