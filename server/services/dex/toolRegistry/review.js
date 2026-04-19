/**
 * @module dex/toolRegistry/review
 * Project review composite tool (§10 §5.1) — fans out the four review
 * specialists in parallel, filters findings, emits tasks + proposals.
 * Intended CEO flow: type "review project X" in Dex HQ → DraftPlan kind
 * = 'review' renders → approve → this tool executes.
 *
 * Spec: docs/dex/phase-e/slice-05-review-project.md §5a,
 *       docs/dex/phase-e/10-dex-proposals.md §5.1.
 */
import * as reviewProjectService from '../reviewProjectService.js'
import * as projectService from '../../projectService.js'

const PROJECT_REQ = (input) => {
  const errors = []
  if (!input?.project_id) errors.push('project_id required')
  return { ok: errors.length === 0, errors }
}

export const REVIEW_TOOLS = [
  {
    name: 'review_project',
    capability_group: 'project_review',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Review a project by fanning out Stitch/Rift/Nova/Echo in parallel. Creates tasks for obvious fixes, proposals for improvements, skips low-signal findings. Returns a summary.',
    validateInput: (input) => {
      const base = PROJECT_REQ(input)
      if (!base.ok) return base
      try {
        const project = projectService.getProject(input.project_id)
        if (!project) return { ok: false, errors: [`project_not_found: ${input.project_id}`] }
      } catch (err) {
        return { ok: false, errors: [`project_lookup_failed: ${err.message}`] }
      }
      return { ok: true, errors: [] }
    },
    captureBefore: (input) => {
      try {
        const p = projectService.getProject(input.project_id)
        return p ? { id: p.id, name: p.name, stage: p.stage } : null
      } catch { return null }
    },
    dispatch: async (input, ctx = {}) =>
      reviewProjectService.reviewProject(input.project_id, {
        parentActionId: ctx.parentActionId,
        sessionId: ctx.sessionId,
      }),
    captureAfter: (output) => output?.summary
      ? {
          findings_total: output.summary.findings_total,
          tasks_created: output.summary.tasks_created,
          proposals_created: output.summary.proposals_created,
          proposals_attached: output.summary.proposals_attached,
          skipped_low_signal: output.summary.skipped_low_signal,
          specialist_errors: output.summary.specialist_errors?.length ?? 0,
        }
      : null,
    // review_project emits child tool calls (create_task / create_proposal /
    // attach_evidence) via the reviewProjectService. Those child rows each
    // have their own compensating_action; reverting this composite is a
    // noop at the top level — CEO reverts individual children from the
    // ledger if wanted.
    compensating_action: () => ({ type: 'none', reason: 'child_actions_have_own_revert' }),
  },
]
