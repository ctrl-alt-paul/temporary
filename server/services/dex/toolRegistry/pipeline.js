/**
 * @module dex/toolRegistry/pipeline
 * Pipeline orchestration tools. Spec 04 §2.3.
 */
import * as taskRunner from '../../taskRunnerService.js'

export const PIPELINE_TOOLS = [
  {
    name: 'start_pipeline',
    capability_group: 'pipeline',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Start (or resume) the pipeline for a project from an optional stage',
    validateInput: (input) => ({
      ok: !!input?.project_id,
      errors: !input?.project_id ? ['project_id required'] : [],
    }),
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
