/**
 * @module dex/runDecision
 * Phase E glue: computes the §01 §4 decision record for a task run, then
 * stashes it via attemptLifecycle.setPendingDecision so every attempt row
 * created during the run carries the record. Called once by taskRunnerService
 * before it routes a task to the CLI or OC gateway path.
 *
 * Manual mode: minimal record (stage_setting only, ceo_manual decided_by).
 * Orchestrated mode: full record built by the Phase E tier resolver,
 * gated on `phase_e.tier_resolver.enabled`.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §4, docs/dex/phase-e/02-manual-vs-orchestrated.md §4
 */
import { setPendingDecision } from '../attemptLifecycle.js'
import { buildManualRecord, buildOrchestratedRecord } from './decisionRecordWriter.js'
import { resolve as resolvePhaseETier } from './tierResolverPhaseE.js'
import { isEnabled as isFlagEnabled, FLAGS } from './phaseEFlags.js'
import { resolveModel } from '../stageSettingsService.js'
import { checkVeto } from './qualityFloorVeto.js'

/**
 * @typedef {Object} StashResult
 * @property {Object} record                     the DecisionRecord stashed
 * @property {Object|null} veto                  §01 §3 veto info if specialist vetoed
 */

/** @typedef {{mode:'manual'|'orchestrated', caller:string, pinnedOverride:Object|null}} RunCtx */

/**
 * Build the decision record for this run and stash it for attemptLifecycle
 * to persist onto each attempt. Fails open — a thrown error is logged and
 * returns a null-veto result (task still runs).
 *
 * @param {Object} task           task row (already loaded by caller)
 * @param {Object|null} project   project row (already loaded by caller)
 * @param {string} engine         resolved engine string
 * @param {RunCtx} runCtx
 * @returns {StashResult}
 */
export function stashForRun(task, project, engine, runCtx) {
  try {
    const mode = runCtx?.mode || 'manual'

    if (mode === 'orchestrated' && isFlagEnabled(FLAGS.TIER_RESOLVER_ENABLED)) {
      const role = inferRoleFromTask(task)
      const draft = resolvePhaseETier(task, {
        role,
        caller: runCtx.caller,
        pinnedOverride: runCtx.pinnedOverride,
      })

      // §01 §3 — specialist quality-floor veto (§3.2 signals). Gated on flag;
      // manual mode skips this check entirely (CEO intent is authoritative).
      if (isFlagEnabled(FLAGS.QUALITY_FLOOR_VETO_ENABLED) && !draft.veto) {
        const veto = checkVeto(task, draft, role)
        if (veto) {
          draft.veto = veto
          draft.signals_considered = [...(draft.signals_considered || []), 'quality_floor_veto']
          draft.rationale = [...(draft.rationale || []), `Specialist veto: ${veto.details}`]
          // chosen stays populated so the record shows what WOULD have dispatched.
        }
      }

      const record = buildOrchestratedRecord(draft, {
        decided_by: draft.veto ? `specialist:${role}` : (runCtx.caller === 'dex' ? 'dex' : `specialist:${role}`),
      })
      setPendingDecision(task.id, record, draft.chosen?.engine || engine)
      return { record, veto: draft.veto ?? null }
    }

    // Manual mode (or orchestrated with flag off) — minimal record preserving CEO intent.
    const model = resolveModel({ projectId: task.project_id, stage: task.stage, taskOverride: task.model_override })
      ?? project?.build_model
      ?? null
    const record = buildManualRecord({
      engine,
      model,
      caller: runCtx?.caller === 'scheduler' ? 'scheduler' : 'ceo',
      source_chain: sourceChainFor(task, project),
    })
    setPendingDecision(task.id, record, engine)
    return { record, veto: null }
  } catch (err) {
    console.error(`[runDecision] stashForRun failed: ${err.message}`)
    return { record: null, veto: null }
  }
}

/**
 * Engine-resolution chain tags for the manual record's rationale (§02 §2.2).
 */
function sourceChainFor(task, project) {
  const chain = []
  if (task.engine_override) chain.push('task_override')
  if (task.stage) chain.push('stage_setting')
  if (project?.build_engine) chain.push('project_default')
  chain.push('fallback')
  return chain
}

/**
 * Map a task row to a specialist sub-agent key. §01 §1 roster; stride is the
 * safe default for unknown department/task_type combinations.
 */
function inferRoleFromTask(task) {
  if (task.department_id === 'engineering' && task.task_type === 'scaffolding') return 'knox'
  if (task.department_id === 'engineering') return 'stride'
  if (task.department_id === 'design' && task.task_type === 'wireframe') return 'stitch'
  if (task.department_id === 'design') return 'nova'
  if (task.department_id === 'qa') return 'rift'
  if (task.department_id === 'ops') return 'echo'
  return 'stride'
}
