/**
 * @module dex/toolRegistry/memory
 * Dex self-memory tools — append/list project and global notes.
 * Spec: docs/dex/04-tools-and-ledger.md §2.10
 */
import * as memoryService from '../../dex/memoryService.js'

const NOT_REVERTABLE = () => ({ type: 'none', reason: 'append_only_memory' })

export const MEMORY_TOOLS = [
  {
    name: 'append_project_note',
    capability_group: 'memory',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Append a markdown note to a project-scoped Dex memory',
    validateInput: (input) => ({
      ok: !!input?.project_id && !!input?.body,
      errors: [
        !input?.project_id && 'project_id required',
        !input?.body && 'body required',
      ].filter(Boolean),
    }),
    captureBefore: () => null,
    dispatch: async (input) => memoryService.appendProjectNote(input),
    captureAfter: (output) => output ? { id: output.id, created_at: output.created_at } : null,
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_project_note', input: { id: output.id } }
      : NOT_REVERTABLE(),
  },
  {
    name: 'append_global_note',
    capability_group: 'memory',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Append a markdown note to the Dex global memory',
    validateInput: (input) => ({
      ok: !!input?.body,
      errors: !input?.body ? ['body required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => memoryService.appendGlobalNote(input),
    captureAfter: (output) => output ? { id: output.id, created_at: output.created_at } : null,
    compensating_action: (_input, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_global_note', input: { id: output.id } }
      : NOT_REVERTABLE(),
  },
  {
    name: 'delete_project_note',
    capability_group: 'memory',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'warn',
    description: 'Delete a project note (used by revert of append)',
    validateInput: (input) => ({ ok: !!input?.id, errors: !input?.id ? ['id required'] : [] }),
    captureBefore: (input) => memoryService.findProjectNote(input.id),
    dispatch: async (input) => { memoryService.deleteProjectNote(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_input, _output, before) => before
      ? { type: 'invoke_tool', tool: 'append_project_note', input: { project_id: before.project_id, body: before.body } }
      : NOT_REVERTABLE(),
  },
  {
    name: 'delete_global_note',
    capability_group: 'memory',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'warn',
    description: 'Delete a global note (used by revert of append)',
    validateInput: (input) => ({ ok: !!input?.id, errors: !input?.id ? ['id required'] : [] }),
    captureBefore: (input) => memoryService.findGlobalNote(input.id),
    dispatch: async (input) => { memoryService.deleteGlobalNote(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_input, _output, before) => before
      ? { type: 'invoke_tool', tool: 'append_global_note', input: { body: before.body } }
      : NOT_REVERTABLE(),
  },
]
