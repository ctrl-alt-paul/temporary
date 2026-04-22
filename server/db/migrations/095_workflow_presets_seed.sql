-- Phase 2 P2b — seed the four CEO-locked workflow-preset bundles into
-- dex_settings.workflow_presets. The workflowPresets orchestrator reads
-- this row (falling back to PRESET_DEFAULTS in the module when absent).
--
-- Engine pins are intentionally NOT part of any bundle — workflow mode
-- and engine choice are orthogonal per-project decisions (design doc
-- 04-presets.md §"Why engine pins are excluded").
--
-- INSERT OR IGNORE so re-running the migration preserves CEO tweaks
-- applied post-seed (direct-SQL edits or future admin UI).
--
-- Spec: docs/dex/phase-2-projects-settings/04-presets.md §Proposed bundles.

INSERT OR IGNORE INTO dex_settings (key, value_json, updated_at)
VALUES (
  'workflow_presets',
  json('{
    "production": {
      "autonomy": "manual",
      "stage_approval": "manual",
      "qa_routing_test": "pause",
      "wireframe_design": "manual",
      "auto_run_qa_fixes": "escalate",
      "timeout": { "enabled": true, "minutes": 60 },
      "auto_retry": { "enabled": true, "max": 2 },
      "notification_mode": "notify_auto_proceed",
      "reports_mode": "final_only",
      "qa_block_mode": "pause_until_authority"
    },
    "smoke": {
      "autonomy": "autonomous",
      "stage_approval": "auto",
      "qa_routing_test": "auto",
      "wireframe_design": "auto",
      "auto_run_qa_fixes": "auto",
      "timeout": { "enabled": true, "minutes": 45 },
      "auto_retry": { "enabled": true, "max": 2 },
      "notification_mode": "silent_auto_proceed",
      "reports_mode": "every_stage",
      "qa_block_mode": "auto_fix"
    },
    "background": {
      "autonomy": "autonomous",
      "stage_approval": "auto",
      "qa_routing_all": "auto",
      "timeout": { "enabled": true, "minutes": 240 },
      "auto_retry": { "enabled": true, "max": 3 },
      "notification_mode": "pause_on_issue",
      "reports_mode": "final_only",
      "qa_block_mode": "auto_fix"
    },
    "off-hours": {
      "autonomy": "continuous",
      "stage_approval": "auto",
      "qa_routing_all": "auto",
      "timeout": { "enabled": true, "minutes": 480 },
      "auto_retry": { "enabled": true, "max": 3 },
      "notification_mode": "pause_on_issue",
      "reports_mode": "final_only",
      "qa_block_mode": "auto_fix"
    }
  }'),
  datetime('now')
);

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-095-workflow-presets-seed',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_095',
  'Seeded workflow_presets bundle (production/smoke/background/off-hours) for P2b apply-preset endpoint.',
  json_object('migration', '095_workflow_presets_seed'),
  datetime('now')
);
