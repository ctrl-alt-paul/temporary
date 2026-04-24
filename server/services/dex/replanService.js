/**
 * @module dex/replanService
 * Shared replan primitives. Detects orphan tasks (status rows with no live
 * work_queue row) and optionally materialises them via propose_plan +
 * decide_plan. Lifted from e2eSmokeService to be reusable across:
 *   - smoke harness (existing) — passes { statuses: ['queued','blocked'] }
 *   - heartbeat reconcile tick (L10) — uses default statuses ['queued']
 *   - future proposal-approval path (Phase 3) — any statuses as callers need
 *
 * The SQL filter mirrors planMaterialiser's live-wq-row dedup so detection
 * and dedup agree on what "already planned" means.
 *
 * Spec: /home/paul/.claude/plans/nested-jumping-feather.md §2 output 1.
 */
import { getDb } from '../../db/sqlite.js'

/**
 * True when `projectId` has ≥1 task (in `statuses`) without a live wq row.
 * Default narrow: ['queued']. Smoke callsite passes ['queued','blocked'] to
 * preserve its existing contract.
 *
 * @param {string} projectId
 * @param {{ statuses?: string[] }} [opts]
 * @returns {boolean}
 */
export function hasOrphanTasks(projectId, { statuses = ['queued'] } = {}) {
  const placeholders = statuses.map(() => '?').join(',')
  const row = getDb().prepare(`
    SELECT COUNT(*) AS n FROM tasks t
     WHERE t.project_id = ?
       AND t.status IN (${placeholders})
       AND NOT EXISTS (
         SELECT 1 FROM work_queue wq
          WHERE wq.task_id = t.id
            AND wq.status NOT IN ('cancelled', 'failed')
       )
  `).get(projectId, ...statuses)
  return (row?.n || 0) > 0
}

/**
 * Returns orphan task rows — needed for notification bodies.
 *
 * @param {string} projectId
 * @param {{ statuses?: string[] }} [opts]
 * @returns {Array<{id:string, title:string, stage:string, status:string}>}
 */
export function listOrphanTasks(projectId, { statuses = ['queued'] } = {}) {
  const placeholders = statuses.map(() => '?').join(',')
  return getDb().prepare(`
    SELECT t.id, t.title, t.stage, t.status
      FROM tasks t
     WHERE t.project_id = ?
       AND t.status IN (${placeholders})
       AND NOT EXISTS (
         SELECT 1 FROM work_queue wq
          WHERE wq.task_id = t.id
            AND wq.status NOT IN ('cancelled', 'failed')
       )
     ORDER BY t.created_at ASC
  `).all(projectId, ...statuses)
}

/**
 * Propose + approve a completion plan for orphan tasks. Idempotent: if
 * hasOrphanTasks returns false, skips both toolbelt invocations.
 *
 * Warn-logs on the empty_plan branch when orphans exist but the builder
 * returned zero tasks — silent return would mask a builder regression.
 *
 * @param {string} projectId
 * @param {{ actor: string, mode: string, statuses?: string[], ctx?: object }} opts
 * @returns {Promise<{ ok: boolean, plan_id?: string|null, rows?: number, reason?: string }>}
 */
export async function proposeAndApproveReplan(projectId, { actor, mode, statuses = ['queued'], ctx = {} } = {}) {
  if (!hasOrphanTasks(projectId, { statuses })) return { ok: true, reason: 'no_orphans', rows: 0 }
  const { invoke } = await import('./toolbelt.js')
  const proposal = await invoke('propose_plan', {
    kind: 'completion',
    project_id: projectId,
    intent: { intent: 'complete_project', params: { project_id: projectId } },
  }, { actor, mode, projectId, ...ctx })
  if (!proposal?.ok) return { ok: false, reason: proposal?.error || 'propose_failed' }
  const planId = proposal.output?.id
  const taskCount = proposal.output?.tasks?.length ?? 0
  if (!planId || taskCount === 0) {
    const orphanCount = listOrphanTasks(projectId, { statuses }).length
    console.warn(`[replanService] empty_plan for project ${projectId} despite ${orphanCount} orphan(s) — builder regression?`)
    return { ok: true, reason: 'empty_plan', plan_id: planId ?? null, rows: 0 }
  }
  const approval = await invoke('decide_plan', {
    plan_id: planId, action: 'approve_execute',
  }, { actor, mode, projectId })
  if (!approval?.ok) return { ok: false, reason: approval?.error || 'decide_failed', plan_id: planId }
  return { ok: true, plan_id: planId, rows: approval.output?.rows ?? 0 }
}

/**
 * Propose only (no approve). The DraftPlan auto-posts to the project chat
 * session via planService.createPlan → sessionService.addMessage — CEO sees
 * it there without extra plumbing. Used by the supervised-mode reconcile
 * branch.
 *
 * Same empty-plan warn behaviour as proposeAndApproveReplan.
 *
 * @param {string} projectId
 * @param {{ actor: string, mode: string, statuses?: string[], ctx?: object }} opts
 * @returns {Promise<{ ok: boolean, plan_id?: string|null, task_count?: number, reason?: string }>}
 */
export async function proposeReplanOnly(projectId, { actor, mode, statuses = ['queued'], ctx = {} } = {}) {
  if (!hasOrphanTasks(projectId, { statuses })) return { ok: true, reason: 'no_orphans' }
  const { invoke } = await import('./toolbelt.js')
  const proposal = await invoke('propose_plan', {
    kind: 'completion',
    project_id: projectId,
    intent: { intent: 'complete_project', params: { project_id: projectId } },
  }, { actor, mode, projectId, ...ctx })
  if (!proposal?.ok) return { ok: false, reason: proposal?.error || 'propose_failed' }
  const taskCount = proposal.output?.tasks?.length ?? 0
  if (taskCount === 0) {
    const orphanCount = listOrphanTasks(projectId, { statuses }).length
    console.warn(`[replanService] propose-only empty_plan for project ${projectId} despite ${orphanCount} orphan(s) — builder regression?`)
  }
  return { ok: true, plan_id: proposal.output?.id ?? null, task_count: taskCount }
}

/**
 * Invoke cancel_plan. Hits the danger-zone gate in autonomous/continuous —
 * the toolbelt queues a CEO approval before flipping rows to cancelled.
 *
 * @param {string} planId
 * @param {{ actor?: string, mode?: string, projectId?: string }} [opts]
 */
export async function cancelReplanPlan(planId, { actor = 'dex', mode = 'autonomous', projectId } = {}) {
  const { invoke } = await import('./toolbelt.js')
  return invoke('cancel_plan', { plan_id: planId }, { actor, mode, projectId })
}
