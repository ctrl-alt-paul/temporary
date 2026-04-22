/**
 * Authority constraints — domain helpers that compute whether a UI control
 * should be disabled because a backend resolver will short-circuit or
 * override its value.
 *
 * Two flavours of constraint:
 *  - **lock** — stage setting (force_manual) blocks an authority grant from
 *    taking effect. Authority control is locked; lift the stage mode first.
 *  - **override** — authority grant renders a per-stage control moot.
 *    Per-stage control is overridden; unset the grant to regain control.
 *
 * Both share one shape — `{disabled, reason, tone}` — so every UI primitive
 * that accepts a `constraint` prop renders identical disabled + tooltip
 * behaviour (see `AuthorityRow.tsx`, `StageTable.tsx`, `QaSection.tsx`).
 *
 * Rules of the module:
 *  - Pure. No React. No queries. Takes data the caller already has, returns
 *    null (no constraint) or a constraint object.
 *  - One helper per distinct constraint. Easy to grep, easy to test.
 *  - Callers decide whether a constraint applies in their context. The
 *    Dex HQ Danger Zone tab, for example, never calls the override helpers
 *    because it edits global defaults — no per-project stages exist there.
 *
 * @module features/project/settings/authorityConstraints
 */
import type { AuthorityRule } from '@/services/DexAuthorityService'
import type { StageSettingsMap } from '@/types/project'

export interface Constraint {
  disabled: boolean
  reason: string
  /** `lock` → stage blocks authority. `override` → authority overrides stage. */
  tone: 'lock' | 'override'
}

// ─── Lock constraints (stage → authority) ────────────────────────────────

/**
 * auto_run_qa_fixes authority grant is hard-locked whenever any stage of the
 * project is set to `approval_mode = 'force_manual'`. Per L5a #015, the
 * backend approval resolver short-circuits force_manual regardless of any
 * authority grant, so setting the grant while any stage is force_manual is
 * a no-op.
 */
export function autoRunQaFixesLockedByForceManual(stageSettings: StageSettingsMap): Constraint | null {
  const locked = Object.values(stageSettings).some(s => s?.approval_mode === 'force_manual')
  if (!locked) return null
  return {
    disabled: true,
    reason: 'force_manual stage in effect — authority grants cannot override. Lift the stage mode on Engine pins to activate this grant.',
    tone: 'lock',
  }
}

// ─── Override constraints (authority → stage) ────────────────────────────

/**
 * Per-stage `approval_mode = manual` is overridden whenever CEO has granted
 * `approve_deliverable_when_stage_manual = auto` on this project (or role
 * default). The backend approval resolver at `approval.js:40-48` consults
 * the authority rule and returns `auto` — so picking 'manual' on a per-stage
 * row while the grant is set is a no-op.
 *
 * `force_manual` is NOT overridden (see `autoRunQaFixesLockedByForceManual`
 * for the other direction). Callers that want to let CEO pick force_manual
 * anyway should not apply this constraint on rows already at force_manual.
 */
export function stageApprovalOverriddenByAuthority(
  rules: AuthorityRule[],
  projectId: string,
): Constraint | null {
  const grant = findProjectOrGlobalAuto(rules, projectId, 'approve_deliverable_when_stage_manual')
  if (!grant) return null
  return {
    disabled: true,
    reason: `Authority grant "Auto-approve deliverables on manual stages" is set to auto${grant.scope === 'global' ? ' globally' : ''}. Per-stage 'manual' selections have no effect until the grant is unset on the General pill.`,
    tone: 'override',
  }
}

/**
 * Per-stage `qa_bug_routing = pause` is overridden whenever CEO has granted
 * `auto_run_qa_fixes = auto`. The resolver will auto-materialise fix +
 * re-test tasks regardless of the per-stage pause preference.
 */
export function qaBugRoutingOverriddenByAuthority(
  rules: AuthorityRule[],
  projectId: string,
): Constraint | null {
  const grant = findProjectOrGlobalAuto(rules, projectId, 'auto_run_qa_fixes')
  if (!grant) return null
  return {
    disabled: true,
    reason: `Authority grant "Auto-run QA fixes" is set to auto${grant.scope === 'global' ? ' globally' : ''}. Per-stage 'pause' selections have no effect until the grant is unset.`,
    tone: 'override',
  }
}

// ─── Internal ────────────────────────────────────────────────────────────

/**
 * Mirrors `server/services/dex/authorityService.resolve()` precedence: a
 * project-scoped rule wins over the global rule. Returns the winning rule
 * only if its resolution is 'auto' — all other resolutions (escalate,
 * block, missing) mean the stage control is NOT overridden.
 */
function findProjectOrGlobalAuto(rules: AuthorityRule[], projectId: string, action: string): AuthorityRule | null {
  const projectRule = rules.find(
    r => r.scope === 'project' && r.project_id === projectId && r.role === 'dex' && r.action === action,
  )
  if (projectRule) return projectRule.resolution === 'auto' ? projectRule : null
  const globalRule = rules.find(
    r => r.scope === 'global' && r.role === 'dex' && r.action === action,
  )
  if (globalRule) return globalRule.resolution === 'auto' ? globalRule : null
  return null
}
