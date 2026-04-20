-- Phase E §01 — authority rules table + per-attempt decision record + min-tier overrides.
-- Everything Dex decides (or escalates) is governed by data, not hardcoded branches.
-- Every task run writes a structured decision record to task_run_attempts.decision_json.
-- Spec: docs/dex/phase-e/01-authority-model.md §2, §4, §7; docs/dex/phase-e/12-migration-rollout.md §1.

-- Step 1 - authority_rules: data-driven governance cascade.
-- Resolution order (most-specific wins):
--   project + role + action > project + action > role + action > global + action.
-- If no match, caller treats as 'escalate' (fail-closed default).
-- Wildcard '*' in action means "any action by this role" (used for CEO entry).
CREATE TABLE IF NOT EXISTS authority_rules (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,                          -- 'global' | 'project' | 'role'
  project_id TEXT REFERENCES projects(id),      -- set when scope='project'
  role TEXT,                                    -- 'ceo' | 'dex' | 'specialist' | 'knox' | 'nova' | ...
  action TEXT NOT NULL,                         -- e.g. 'tier_downgrade', 'approve_gate', '*'
  condition_json TEXT,                          -- structured pre-conditions (e.g. {"max_budget_pct":85})
  resolution TEXT NOT NULL,                     -- 'auto' | 'escalate' | 'block' | 'log_only'
  rationale TEXT,
  created_by TEXT NOT NULL,                     -- 'seed' | 'ceo' | 'dex'
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_authority_action ON authority_rules(action, scope);
CREATE INDEX IF NOT EXISTS idx_authority_project ON authority_rules(project_id, action) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_authority_role ON authority_rules(role, action) WHERE role IS NOT NULL;

-- Step 2 - decision record + engine tracking on every task run attempt.
-- decision_json captures the full §01 §4.2 schema: who decided, chosen tier,
-- signals considered, alternatives rejected, veto/override. Never null once
-- the attempt has started.
ALTER TABLE task_run_attempts ADD COLUMN decision_json TEXT;
ALTER TABLE task_run_attempts ADD COLUMN engine_used TEXT;

-- Step 3 - min-tier overrides at project + stage scope. Effective floor is the
-- most-capable of role, stage, project. NULL means no override; role default applies.
-- Values: 1 = premium most-capable, 2 = mid, 3 = cheap cheapest viable.
ALTER TABLE projects ADD COLUMN min_tier_override INTEGER;
ALTER TABLE project_stage_settings ADD COLUMN min_tier_override INTEGER;

-- Step 4 - seed rules from §01 §2 table. INSERT OR IGNORE so re-apply is idempotent.
-- Dex actions
INSERT OR IGNORE INTO authority_rules (id, scope, role, action, condition_json, resolution, rationale, created_by) VALUES
  ('seed_dex_tier_downgrade',
   'global', 'dex', 'tier_downgrade',
   '{"same_provider":true,"within_floor":true}',
   'auto',
   'Dex may downgrade tier within specialist floor and same provider without escalation.',
   'seed'),
  ('seed_dex_tier_upgrade',
   'global', 'dex', 'tier_upgrade',
   '{"within_budget":true}',
   'auto',
   'Dex may upgrade tier when budget has headroom.',
   'seed'),
  ('seed_dex_switch_provider',
   'global', 'dex', 'switch_provider',
   '{"trigger":"credits_exhausted"}',
   'auto',
   'Dex may switch providers when preferred credits are exhausted; notify after.',
   'seed'),
  ('seed_dex_pause_task',
   'global', 'dex', 'pause_task',
   NULL,
   'auto',
   'Dex may pause any task without escalation.',
   'seed'),
  ('seed_dex_approve_gate',
   'global', 'dex', 'approve_gate',
   NULL,
   'escalate',
   'Gate approval is never-allowlistable — CEO must approve stage advances.',
   'seed'),
  ('seed_dex_send_back_stage',
   'global', 'dex', 'send_back_stage',
   NULL,
   'escalate',
   'Sending a stage back is never-allowlistable — CEO must confirm.',
   'seed'),
  ('seed_dex_gate_advance_if_target_stage_queued',
   'global', 'dex', 'gate_advance_if_target_stage_queued',
   NULL,
   'block',
   'Cannot advance a gate while target-stage tasks are still queued.',
   'seed'),
  ('seed_dex_approve_deliverable_when_stage_manual',
   'global', 'dex', 'approve_deliverable_when_stage_manual',
   NULL,
   'block',
   'Stage approval_mode=manual means Dex cannot auto-approve deliverables.',
   'seed'),
  ('seed_dex_override_quality_floor',
   'global', 'dex', 'override_quality_floor',
   NULL,
   'escalate',
   'Quality-floor breaches must be resolved by CEO (approve tier up / wait / force-run).',
   'seed'),
  ('seed_dex_budget_throttle_reached',
   'global', 'dex', 'budget_throttle_reached',
   '{"pct_used_gte":85}',
   'auto',
   'At budget throttle, force cheapest within floor and notify. Not escalated.',
   'seed'),
  ('seed_dex_budget_stop_reached',
   'global', 'dex', 'budget_stop_reached',
   '{"pct_used_gte":95}',
   'escalate',
   'At budget stop, all Dex-initiated dispatch halts until CEO raises cap or pauses.',
   'seed'),
  ('seed_dex_retry_task_same_tier',
   'global', 'dex', 'retry_task_same_tier',
   '{"attempt_count_lte":2}',
   'auto',
   'First two retries at same tier are auto.',
   'seed'),
  ('seed_dex_retry_task_upgrade_tier',
   'global', 'dex', 'retry_task_upgrade_tier',
   '{"failed_count_gte":2}',
   'auto',
   'Upgrade tier on third attempt after two failures; logged, not escalated.',
   'seed');

-- Specialist actions
INSERT OR IGNORE INTO authority_rules (id, scope, role, action, condition_json, resolution, rationale, created_by) VALUES
  ('seed_specialist_veto_quality_floor',
   'global', 'specialist', 'veto_quality_floor',
   '{"trigger":"min_viable_tier_breach"}',
   'auto',
   'Specialists have standing authority to veto tier downgrades that breach their quality floor.',
   'seed'),
  ('seed_specialist_file_proposal',
   'global', 'specialist', 'file_proposal',
   NULL,
   'auto',
   'Specialists may file proposals from any source without escalation.',
   'seed');

-- CEO — unrestricted authority. Wildcard action '*' means "any action by CEO is auto".
-- Resolver code still logs every CEO override to decision_json (override.type + rationale).
INSERT OR IGNORE INTO authority_rules (id, scope, role, action, condition_json, resolution, rationale, created_by) VALUES
  ('seed_ceo_wildcard',
   'global', 'ceo', '*',
   NULL,
   'auto',
   'CEO has unrestricted authority. Overrides must still be explicit, logged, and attributable.',
   'seed');
