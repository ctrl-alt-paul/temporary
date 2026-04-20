-- Phase E §05 + §10 — task-scoped notification preferences + proposal metadata.
-- Spec: docs/dex/phase-e/05-notifications-receipts.md §5,
--       docs/dex/phase-e/10-dex-proposals.md (§10 pre-wiring),
--       docs/dex/phase-e/12-migration-rollout.md §1.

-- Step 1 - task-level preference scope on notifications.
-- Enables "only notify me when wireframe task completes" (§05 §5.3).
-- Resolution cascade upgrade lives in application code, not SQL.
ALTER TABLE notification_preferences ADD COLUMN task_id TEXT;

CREATE INDEX IF NOT EXISTS idx_notification_prefs_task
  ON notification_preferences(scope, task_id, event_type)
  WHERE task_id IS NOT NULL;

-- Step 2 - Dex-proposal pre-wiring (§10). Added here because the migration
-- block is named "notifications + proposals" in §12 §1 migration inventory.
ALTER TABLE proposals ADD COLUMN similar_to_json TEXT;
ALTER TABLE project_chat_messages ADD COLUMN source_proposal_id TEXT;
