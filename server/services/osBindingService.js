/**
 * @module osBindingService
 * CRUD service layer for os_bindings — declares where a managed definition
 * applies. Phase 2 Task 02 of the Validation/Playbooks/Prompts OS.
 *
 * The resolver lives in `osBindingResolver`; this service handles validated
 * mutation only.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-2-definition-layer/02-implement-binding-model-and-resolver.md
 */
import { randomUUID } from 'node:crypto'
import * as bindingRepo from '../repos/osBindingRepo.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

export const VALID_BINDING_TYPES = [
  'task_execution',
  'project_chat',
  'ideas_lab',
  'market_validation',
  'gate',
  'manual_work',
  'qa',
]

const SCOPE_DIMENSIONS = [
  'department_id', 'stage', 'task_type', 'runtime_type', 'engine_type', 'project_id',
]

/**
 * Create a new binding row.
 *
 * @param {object} fields
 * @param {string} fields.definition_id
 * @param {string} fields.binding_type
 * @param {string} [fields.department_id]
 * @param {string} [fields.stage]
 * @param {string} [fields.task_type]
 * @param {string} [fields.runtime_type]
 * @param {string} [fields.engine_type]
 * @param {string} [fields.project_id]
 * @param {number} [fields.priority=0]
 */
export function createBinding(fields) {
  if (!fields?.definition_id) throw new ValidationError('definition_id is required')
  if (!VALID_BINDING_TYPES.includes(fields.binding_type)) {
    throw new ValidationError(`binding_type must be one of ${VALID_BINDING_TYPES.join(', ')}`)
  }
  if (!defRepo.findById(fields.definition_id)) {
    throw new NotFoundError('definition', fields.definition_id)
  }

  const id = randomUUID()
  const row = {
    id,
    definition_id: fields.definition_id,
    binding_type: fields.binding_type,
    priority: fields.priority ?? 0,
    active: 1,
  }
  for (const dim of SCOPE_DIMENSIONS) {
    row[dim] = fields[dim] ?? null
  }
  bindingRepo.create(row)
  return bindingRepo.findById(id)
}

/** Fetch a binding by id; throws NotFoundError if missing. */
export function getBinding(id) {
  const row = bindingRepo.findById(id)
  if (!row) throw new NotFoundError('binding', id)
  return row
}

/** List bindings with optional filters (delegates to repo). */
export function listBindings(filters = {}) {
  return bindingRepo.listAll(filters)
}

/** List all bindings for a definition (newest priority first). */
export function listBindingsForDefinition(definitionId) {
  if (!defRepo.findById(definitionId)) {
    throw new NotFoundError('definition', definitionId)
  }
  return bindingRepo.findByDefinitionId(definitionId)
}

/**
 * Update mutable binding fields. Scope dimensions, binding_type, priority,
 * and active flag are all editable; definition_id is not.
 */
export function updateBinding(id, updates) {
  getBinding(id) // 404
  const writable = {}
  if (updates.binding_type !== undefined) {
    if (!VALID_BINDING_TYPES.includes(updates.binding_type)) {
      throw new ValidationError(`binding_type must be one of ${VALID_BINDING_TYPES.join(', ')}`)
    }
    writable.binding_type = updates.binding_type
  }
  for (const dim of SCOPE_DIMENSIONS) {
    if (updates[dim] !== undefined) writable[dim] = updates[dim]
  }
  if (updates.priority !== undefined) writable.priority = updates.priority
  if (updates.active !== undefined)   writable.active = updates.active ? 1 : 0
  if (Object.keys(writable).length === 0) return getBinding(id)
  bindingRepo.updateFields(id, writable)
  return bindingRepo.findById(id)
}

/** Delete a binding by id. */
export function deleteBinding(id) {
  getBinding(id) // 404
  bindingRepo.deleteById(id)
}
