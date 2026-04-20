/**
 * @module dex/toolRegistry/pipeline
 * Pipeline orchestration tools. Spec 04 §2.3.
 */
import * as taskRunner from '../../taskRunnerService.js'
import { getDb } from '../../../db/sqlite.js'

/**
 * When a plan has been materialised for this project, the scheduler owns
 * dispatch — calling start_pipeline would bypass scheduled_at and re-enter
 * the early-fire regression that Gloworm 2.0's overnight test exposed.
 * Returns the offending row count so the error message can explain why.
 */
function countActivePlanRows(projectId) {
  if (!projectId) return 0
  const row = getDb().prepare(
    `SELECT COUNT(*) as n FROM work_queue
     WHERE project_id = ?
       AND plan_id IS NOT NULL
       AND status IN ('queued', 'scheduled')`,
  ).get(projectId)
  return row?.n || 0
}

export const PIPELINE_TOOLS = [
  {
    name: 'start_pipeline',
    capability_group: 'pipeline',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Start (or resume) the pipeline for a project from an optional stage',
    validateInput: (input) => {
      if (!input?.project_id) return { ok: false, errors: ['project_id required'] }
      const activeRows = countActivePlanRows(input.project_id)
      if (activeRows > 0) {
        return {
          ok: false,
          errors: [
            `project has ${activeRows} active plan work_queue row(s) — use decide_plan / reschedule_plan instead so scheduled_at is respected`,
          ],
        }
      }
      return { ok: true, errors: [] }
    },
    captureBefore: (input) => {
      try { return taskRunner.getPipelineStatus(input.project_id) } catch { return null }
    },
    // Dex-initiated pipeline start — orchestrated mode so every task in the
    // pipeline runs the Phase E multi-signal resolver + decision record.
    dispatch: async (input) => taskRunner.runPipeline(input.project_id, input.from_stage || null, {
      mode: 'orchestrated',
      caller: 'dex',
      ...(input.options || {}),
    }),
    captureAfter: (output) => output || null,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'cancel_pipeline', input: { project_id: input.project_id } }),
  },
  {
    name: 'cancel_pipeline',
    capability_group: 'pipeline',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Cancel a running pipeline (aborts currently-running tasks)',
    validateInput: (input) => ({
      ok: !!input?.project_id,
      errors: !input?.project_id ? ['project_id required'] : [],
    }),
    captureBefore: (input) => {
      try { return taskRunner.getPipelineStatus(input.project_id) } catch { return null }
    },
    dispatch: async (input) => taskRunner.cancelPipeline(input.project_id),
    captureAfter: (output) => output || null,
    compensating_action: () => ({ type: 'none', reason: 'cancel_is_one_way_use_start_to_resume' }),
  },
]
