/**
 * @module osDefinitionService
 * Definition CRUD + archive lifecycle for the Validation/Playbooks/Prompts OS.
 * Phase 2 Task 01 — managed definition shell, no runtime cutover.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-2-definition-layer/01-implement-definition-version-lifecycle.md
 */
import { randomUUID } from 'node:crypto'
import * as defRepo from '../repos/osDefinitionRepo.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

const VALID_TYPES = ['playbook', 'prompt', 'validation', 'parser_contract', 'governance']

/**
 * Create a new managed definition shell. Starts in `draft` status with no
 * versions yet — callers create the first draft via osVersionService.createDraft().
 *
 * @param {object} fields
 * @param {string} fields.definition_type one of playbook|prompt|validation|parser_contract
 * @param {string} fields.key stable logical identifier (must be globally unique)
 * @param {string} fields.title
 * @param {string} [fields.owner_domain]
 */
export function createDefinition(fields) {
  if (!fields?.key)   throw new ValidationError('key is required')
  if (!fields?.title) throw new ValidationError('title is required')
  if (!VALID_TYPES.includes(fields.definition_type)) {
    throw new ValidationError(`definition_type must be one of ${VALID_TYPES.join(', ')}`)
  }
  if (defRepo.findByKey(fields.key)) {
    throw new ConflictError(`definition with key '${fields.key}' already exists`)
  }

  const id = randomUUID()
  defRepo.create({
    id,
    definition_type: fields.definition_type,
    key: fields.key,
    title: fields.title,
    owner_domain: fields.owner_domain ?? null,
    status: 'draft',
  })
  return defRepo.findById(id)
}

/** Fetch a definition by id; throws NotFoundError if missing. */
export function getDefinition(id) {
  const def = defRepo.findById(id)
  if (!def) throw new NotFoundError('definition', id)
  return def
}

/** Fetch a definition by key; throws NotFoundError if missing. */
export function getDefinitionByKey(key) {
  const def = defRepo.findByKey(key)
  if (!def) throw new NotFoundError('definition', key)
  return def
}

/** Pass-through to repo list with filter normalisation. */
export function listDefinitions(filters = {}) {
  return defRepo.listAll(filters)
}

/**
 * Archive a definition. Preserves all version history — nothing is deleted.
 * Idempotent: archiving an already-archived definition is a no-op.
 */
export function archiveDefinition(id) {
  const def = getDefinition(id)
  if (def.status === 'archived') return def
  defRepo.updateFields(id, { status: 'archived' })
  return defRepo.findById(id)
}
