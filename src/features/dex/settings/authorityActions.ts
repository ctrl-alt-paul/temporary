/**
 * Metadata for the six CEO-editable dex authority actions. Shared between
 * the Dex HQ Projects tab (per-project overrides) and the Danger Zone tab
 * (global defaults) so the two surfaces can't drift on labels or intent.
 * Spec: docs/dex/phase-e/01-authority-model.md §2.
 * @module features/dex/settings/authorityActions
 */

export type AuthorityResolution = 'auto' | 'escalate' | 'block' | 'log_only'
export type AuthorityGroupId = 'gate' | 'deliverable' | 'quality' | 'qa'

export interface AuthorityActionMeta {
  action: string
  label: string
  description: string
  /** What the shipped seed row in migration 073 says globally. Used for copy only — runtime reads the actual rule. */
  seedDefault: 'auto' | 'escalate' | 'block'
  group: AuthorityGroupId
}

/**
 * Seven Dex actions the CEO governs from Settings. Everything in the
 * authority_rules seed that isn't CEO-facing (tier_upgrade, switch_provider,
 * pause_task, retry_*, budget_*, file_proposal, veto_quality_floor) stays
 * on its global seed — those are operational decisions, not governance.
 *
 * The seventh action, `auto_run_qa_fixes`, is also surfaced contextually on
 * the QA pill (with a force_manual lock-out callout) — both render the same
 * authority_rules row, so writes on either surface reflect on both.
 */
export const AUTHORITY_ACTIONS: readonly AuthorityActionMeta[] = [
  {
    action: 'approve_gate',
    label: 'Advance stage gates',
    description: 'When a stage finishes, Dex advances the project to the next stage.',
    seedDefault: 'escalate',
    group: 'gate',
  },
  {
    action: 'send_back_stage',
    label: 'Send a stage back',
    description: "Dex moves the project back a stage when new scope or bugs emerge (e.g. QA sends 'build' back to 'spec').",
    seedDefault: 'escalate',
    group: 'gate',
  },
  {
    action: 'gate_advance_if_target_stage_queued',
    label: 'Skip ahead to a queued stage',
    description: 'If the next stage already has queued tasks, Dex advances without waiting for the current stage to close out.',
    seedDefault: 'block',
    group: 'gate',
  },
  {
    action: 'approve_deliverable_when_stage_manual',
    label: 'Auto-approve deliverables on manual stages',
    description: 'On a stage set to manual approval, Dex still auto-approves deliverables that pass validation.',
    seedDefault: 'block',
    group: 'deliverable',
  },
  {
    action: 'tier_downgrade',
    label: 'Downgrade to cheaper tiers',
    description: "Dex picks a cheaper tier within the same provider when it judges the task doesn't need the premium model.",
    seedDefault: 'auto',
    group: 'quality',
  },
  {
    action: 'override_quality_floor',
    label: 'Override a quality-floor veto',
    description: 'When a specialist vetoes a task because the chosen tier is below its minimum, Dex overrides and runs anyway.',
    seedDefault: 'escalate',
    group: 'quality',
  },
  {
    action: 'auto_run_qa_fixes',
    label: 'Auto-run QA fixes',
    description: 'When QA recommends Fix Required, Dex materialises bug-fix + re-test tasks without pausing for CEO approval. Hard-locked when any stage is force_manual (L5a #015) — the QA pill surfaces that nuance.',
    seedDefault: 'escalate',
    group: 'qa',
  },
] as const

export interface AuthorityGroupMeta {
  id: AuthorityGroupId
  label: string
  description: string
}

export const AUTHORITY_GROUPS: readonly AuthorityGroupMeta[] = [
  { id: 'gate', label: 'Gate flow', description: 'Moving a project between stages.' },
  { id: 'deliverable', label: 'Deliverables', description: 'Approving task output.' },
  { id: 'quality', label: 'Cost & quality', description: 'Tier and quality decisions.' },
  { id: 'qa', label: 'QA orchestration', description: 'Auto-materialising fix + re-test tasks on QA Fix Required.' },
] as const

/** Human-readable text for a resolution value — used in hints and tooltips. */
export function resolutionLabel(r: AuthorityResolution): string {
  switch (r) {
    case 'auto': return 'Dex proceeds without asking'
    case 'escalate': return 'Dex queues the action for CEO'
    case 'block': return 'Action is rejected outright'
    case 'log_only': return 'Action proceeds; logged only'
  }
}
