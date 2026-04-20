-- Phase E §09 + §04 — plan-aware work queue.
-- Adds plan_id/plan_sequence/depends_on_job_id on work_queue so a DraftPlan
-- materialises as an ordered set of jobs the scheduler can pick up, and
-- estimate columns on tasks so DraftPlan aggregation has real numbers.
-- Spec: docs/dex/phase-e/04-completion-workflow.md §5,
--       docs/dex/phase-e/09-calendar-intelligence.md (scheduled),
--       docs/dex/phase-e/12-migration-rollout.md §1.

-- Step 1 - plan grouping + dependency on work_queue.
-- plan_id is a DraftPlan id (UUID); plan_sequence orders jobs within a plan;
-- depends_on_job_id enables explicit chains beyond plan_sequence.
ALTER TABLE work_queue ADD COLUMN plan_id TEXT;
ALTER TABLE work_queue ADD COLUMN plan_sequence INTEGER;
ALTER TABLE work_queue ADD COLUMN depends_on_job_id TEXT;

-- Composite index for plan lookups + ordered execution.
CREATE INDEX IF NOT EXISTS idx_work_queue_plan ON work_queue(plan_id, plan_sequence)
  WHERE plan_id IS NOT NULL;

-- Step 2 - task estimates used by DraftPlan aggregates (§04 §3.1).
-- estimated_duration_min: spec agent writes it from complexity bucket + role.
-- complexity_bucket: S/M/L hint from spec agent, consumed by the tier resolver.
ALTER TABLE tasks ADD COLUMN estimated_duration_min INTEGER;
ALTER TABLE tasks ADD COLUMN complexity_bucket TEXT; -- 'S' | 'M' | 'L'
