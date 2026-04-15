/**
 * @module dex/toolRegistry/idea
 * Ideas lab + canvas tools + brief approval. Spec 04 §2.7.
 */
import * as ideasService from '../../ideasService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

const snapIdea = (i) => i ? { id: i.id, name: i.name, stage: i.stage, archived: i.archived } : null

export const IDEA_TOOLS = [
  {
    name: 'create_idea',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a new idea in the Ideas Lab',
    validateInput: (input) => ({
      ok: !!input?.name,
      errors: !input?.name ? ['name required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => ideasService.createIdea(input.name),
    captureAfter: (output) => snapIdea(output),
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_idea', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_idea',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch an idea (name, stage, archived)',
    validateInput: REQ_ID,
    captureBefore: (input) => snapIdea(ideasService.getIdea(input.id)),
    dispatch: async (input) => { const { id, ...patch } = input; return ideasService.updateIdea(id, patch) },
    captureAfter: (output) => snapIdea(output),
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_idea', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'delete_idea',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete an idea (hard delete)',
    validateInput: REQ_ID,
    captureBefore: (input) => ideasService.getIdea(input.id),
    dispatch: async (input) => { ideasService.deleteIdea(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'create_idea', input: { name: before.name }, note: 'recreated (new id, fields lost)' }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'duplicate_idea',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Duplicate an existing idea (copies canvas + messages)',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => ideasService.duplicateIdea(input.id),
    captureAfter: (output) => snapIdea(output),
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_idea', input: { id: output.id } }
      : { type: 'none', reason: 'duplicate_failed' },
  },
  {
    name: 'add_canvas_item',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Add an item to an idea canvas',
    validateInput: (input) => ({
      ok: !!input?.idea_id,
      errors: !input?.idea_id ? ['idea_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => ideasService.addCanvasItem(input.idea_id, input.fields || {}),
    captureAfter: (output) => output,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_canvas_item', input: { id: output.id } }
      : { type: 'none', reason: 'add_failed' },
  },
  {
    name: 'update_canvas_item',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Update a canvas item',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => { const { id, ...patch } = input; return ideasService.updateCanvasItem(id, patch) },
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'canvas_item_before_not_captured_yet' }),
  },
  {
    name: 'delete_canvas_item',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Delete a canvas item',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => { ideasService.deleteCanvasItem(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: () => ({ type: 'none', reason: 'canvas_item_not_restorable_without_snapshot' }),
  },
  {
    name: 'approve_brief',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Approve a brief (transitions idea to project-ready)',
    validateInput: REQ_ID,
    captureBefore: (input) => ideasService.getBrief(input.id),
    dispatch: async (input) => ideasService.approveBrief(input.id),
    captureAfter: (output) => output,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'retract_brief', input: { id: input.id } }),
  },
  {
    name: 'retract_brief',
    capability_group: 'idea',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Retract a previously-approved brief',
    validateInput: REQ_ID,
    captureBefore: (input) => ideasService.getBrief(input.id),
    dispatch: async (input) => ideasService.retractBrief(input.id),
    captureAfter: (output) => output,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'approve_brief', input: { id: input.id } }),
  },
]
