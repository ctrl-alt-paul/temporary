/**
 * @module dex/toolRegistry/composite
 * Composite-style tools that chain existing services:
 *   retry_task_with_prompt — append prompt suffix then re-run task
 *   convert_proposal_to_project — derive brief from proposal + create project
 *
 * Previously deferred from Stage 2.4. Landing as part of the Phase B cleanup
 * pass now that all wrapped services + tools exist.
 */
import * as taskService from '../../taskService.js'
import * as taskRunner from '../../taskRunnerService.js'
import * as proposalService from '../../proposalService.js'
import * as projectService from '../../projectService.js'
import * as briefService from '../../briefService.js'
import { getDb } from '../../../db/sqlite.js'
import { randomUUID } from 'node:crypto'

export const COMPOSITE_TOOLS = [
  {
    name: 'retry_task_with_prompt',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Re-run a task after appending a prompt suffix to its description. Useful for "Knox, try again focusing on error handling."',
    validateInput: (input) => {
      const errors = []
      if (!input?.id) errors.push('id required')
      if (!input?.prompt_suffix || typeof input.prompt_suffix !== 'string') errors.push('prompt_suffix required (string)')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      const t = taskService.getTask(input.id)
      return t ? { id: t.id, description: t.description, status: t.status } : null
    },
    dispatch: async (input) => {
      const task = taskService.getTask(input.id)
      if (!task) throw new Error(`task_not_found: ${input.id}`)
      // If task is terminal (done/blocked), force it back to queued so it can run again.
      if (['done', 'blocked'].includes(task.status)) {
        taskService.transitionTask(input.id, 'queued')
      }
      // Append the suffix to the description so the next prompt assembly picks it up.
      const newDescription = task.description
        ? `${task.description}\n\n---\nRetry guidance: ${input.prompt_suffix}`
        : `Retry guidance: ${input.prompt_suffix}`
      taskService.updateTask(input.id, { description: newDescription })
      // Fire the real run — composite tool called from Dex, so orchestrated.
      return taskRunner.runTask(input.id, {
        mode: 'orchestrated',
        caller: 'dex',
        ...(input.options || {}),
      })
    },
    captureAfter: (output, input) => ({ id: input.id, status: output?.status || null }),
    compensating_action: (input, _output, before) => before?.description
      ? { type: 'composite', steps: [
          { type: 'invoke_tool', tool: 'abort_task', input: { id: input.id } },
          { type: 'invoke_tool', tool: 'update_task', input: { id: input.id, description: before.description } },
        ] }
      : { type: 'invoke_tool', tool: 'abort_task', input: { id: input.id } },
  },

  {
    name: 'convert_proposal_to_project',
    capability_group: 'proposal',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'warn',
    description: 'Turn an approved proposal into a project. Derives a brief from the proposal, creates the project, marks proposal converted. (Danger Zone — creates a new project.)',
    validateInput: (input) => ({
      ok: !!input?.proposal_id,
      errors: !input?.proposal_id ? ['proposal_id required'] : [],
    }),
    captureBefore: (input) => proposalService.getProposal(input.proposal_id),
    dispatch: async (input) => {
      const proposal = proposalService.getProposal(input.proposal_id)
      if (!proposal) throw new Error(`proposal_not_found: ${input.proposal_id}`)

      // Build a brief_content JSON from the proposal's analysis_json + summary.
      let analysis = {}
      try { analysis = JSON.parse(proposal.analysis_json || '{}') } catch { /* leave empty */ }
      const briefContent = {
        name: input.overrides?.name || proposal.title,
        description: input.overrides?.description || proposal.summary || '',
        problem: input.overrides?.problem || analysis.gap || proposal.summary || '',
        users: input.overrides?.users || analysis.target_users || '',
        features: input.overrides?.features || (Array.isArray(analysis.suggested_features) ? { must: analysis.suggested_features } : {}),
        constraints: input.overrides?.constraints || [],
        techStack: input.overrides?.tech_stack || '',
        monetisation: input.overrides?.monetisation || analysis.monetisation_angle || '',
        metrics: [],
        risks: Array.isArray(analysis.risks) ? analysis.risks : [],
        decisions: [],
        questions: [],
        source_proposal_id: proposal.id,
      }

      // Write a brief directly (status=approved so it's immediately consumable by createProjectFromBrief)
      const briefId = randomUUID()
      const db = getDb()
      db.prepare(
        `INSERT INTO briefs (id, project_id, idea_id, content_json, status, version, created_at, approved_at, approved_by)
         VALUES (?, NULL, NULL, ?, 'approved', 1, datetime('now'), datetime('now'), 'dex')`
      ).run(briefId, JSON.stringify(briefContent))

      // Create the project from that brief
      const project = projectService.createProjectFromBrief(briefId)

      // Link brief to the new project + mark proposal converted
      db.prepare('UPDATE briefs SET project_id = ? WHERE id = ?').run(project.id, briefId)
      proposalService.updateProposal(proposal.id, {
        status: 'approved',
        target_project_id: project.id,
      })

      return { project_id: project.id, brief_id: briefId, proposal_id: proposal.id }
    },
    captureAfter: (output) => output,
    compensating_action: (_input, output) => output?.project_id
      ? { type: 'composite', steps: [
          { type: 'invoke_tool', tool: 'archive_project', input: { id: output.project_id } },
          { type: 'invoke_tool', tool: 'update_proposal', input: { id: output.proposal_id, status: 'pending', target_project_id: null } },
        ] }
      : { type: 'none', reason: 'convert_failed' },
  },
]
