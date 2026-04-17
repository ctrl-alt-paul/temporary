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
import { resolveStageModel } from '../stageSettingsService.js'

/** @typedef {{mode:'manual'|'orchestrated', caller:string, pinnedOverride:Object|null}} RunCtx */

/**
 * Build the decision record for this run and stash it for attemptLifecycle
 * to persist onto each attempt. Fails open — a thrown error is logged but
 * does not block task execution.
 *
 * @param {Object} task           task row (already loaded by caller)
 * @param {Object|null} project   project row (already loaded by caller)
 * @param {string} engine         resolved engine string
 * @param {RunCtx} runCtx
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
      const record = buildOrchestratedRecord(draft, {
        decided_by: runCtx.caller === 'dex' ? 'dex' : `specialist:${role}`,
      })
      setPendingDecision(task.id, record, draft.chosen?.engine || engine)
      return
    }

    // Manual mode (or orchestrated with flag off) — minimal record preserving CEO intent.
    const model = resolveStageModel(task.project_id, task.stage, task.model_override)
      ?? project?.build_model
      ?? null
    const record = buildManualRecord({
      engine,
      model,
      caller: runCtx?.caller === 'scheduler' ? 'scheduler' : 'ceo',
      source_chain: sourceChainFor(task, project),
    })
    setPendingDecision(task.id, record, engine)
  } catch (err) {
    console.error(`[runDecision] stashForRun failed: ${err.message}`)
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
