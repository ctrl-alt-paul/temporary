/**
 * @module dex/toolRegistry/bulk
 * Bulk-create tasks tool. Special: the tool's dispatch writes the ledger's
 * parent row (via toolbelt) and each taskService.createTask call produces
 * a legacy audit row. Phase B.2 will link the per-task legacy rows to the
 * parent action via parent_action_id (task #20).
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2.1, docs/dex/08f-must-build-endpoints.md §3
 */
import { bulkCreateTasks } from '../../taskBulkService.js'

export const BULK_TOOLS = [
  {
    name: 'bulk_create_tasks',
    capability_group: 'task',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Create many tasks in one transaction (all-or-nothing, cap 100)',
    validateInput: (input) => {
      const errors = []
      if (!input?.project_id) errors.push('project_id required')
      if (!Array.isArray(input?.tasks)) errors.push('tasks must be an array')
      else if (input.tasks.length === 0) errors.push('tasks array empty')
      else if (input.tasks.length > 100) errors.push('tasks array exceeds cap of 100')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => bulkCreateTasks(input),
    captureAfter: (output) => output?.created
      ? { created_ids: output.created.map(t => t.id), count: output.created.length }
      : null,
    compensating_action: (_input, output) => {
      if (!output?.created || output.created.length === 0) {
        return { type: 'none', reason: 'nothing_created' }
      }
      // Composite: reverse order, delete each
      return {
        type: 'composite',
        steps: [...output.created].reverse().map(t => ({
          type: 'invoke_tool', tool: 'delete_task', input: { id: t.id },
        })),
      }
    },
  },
]
