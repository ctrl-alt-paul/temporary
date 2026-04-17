-- Phase E §04 — DraftPlan lookup column on dex_messages.
-- buildDraftPlan returns plans with a uuid id; the API needs to look up a
-- plan by that id in O(log n). plan_json stores the full DraftPlan; plan_id
-- materialises the id out of the JSON so it can be indexed directly.
-- Spec: docs/dex/phase-e/04-completion-workflow.md §3.3 + §10,
--       docs/dex/phase-e/12-migration-rollout.md §1.

ALTER TABLE dex_messages ADD COLUMN plan_id TEXT;

CREATE INDEX IF NOT EXISTS idx_dex_messages_plan_id ON dex_messages(plan_id)
  WHERE plan_id IS NOT NULL;
