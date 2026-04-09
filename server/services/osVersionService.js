/**
 * @module osVersionService
 * Version lifecycle for managed OS definitions: draft creation, draft edits,
 * publish, and lookup. Enforces the spec invariants:
 *
 *  - only one draft per definition at a time
 *  - published versions are immutable (no edits after published_at is set)
 *  - publish promotes the draft and updates the definition's current_version_id
 *  - archived definitions cannot accept new drafts or publishes
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-2-definition-layer/01-implement-definition-version-lifecycle.md
 */
import { randomUUID } from 'node:crypto'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as defService from './osDefinitionService.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

const VALID_FORMATS = ['markdown', 'json', 'text']

/**
 * Create a new draft version on a definition.
 *
 * If the definition has a current published version and `content_body` is
 * not supplied, the published content is copied as the starting point.
 * Throws ConflictError if a draft already exists, or if the definition is archived.
 *
 * @param {string} definitionId
 * @param {object} input
 * @param {string} [input.content_body] starting content (defaults to copy of published)
 * @param {'markdown'|'json'|'text'} [input.content_format]
 * @param {object} [input.metadata]
 * @param {string} [input.change_summary]
 * @param {string} [input.created_by]
 */
export function createDraft(definitionId, input = {}) {
  const def = defService.getDefinition(definitionId)
  if (def.status === 'archived') {
    throw new ConflictError(`definition '${def.key}' is archived; cannot create new drafts`)
  }
  const existingDraft = defRepo.findDraftVersion(definitionId)
  if (existingDraft) {
    throw new ConflictError(
      `definition '${def.key}' already has an active draft (version ${existingDraft.version_number})`
    )
  }

  const published = currentPublished(def)
  const content_body  = input.content_body  ?? published?.content_body  ?? ''
  const content_format = input.content_format ?? published?.content_format ?? 'markdown'
  if (!VALID_FORMATS.includes(content_format)) {
    throw new ValidationError(`content_format must be one of ${VALID_FORMATS.join(', ')}`)
  }

  const versionId = randomUUID()
  defRepo.createVersion({
    id: versionId,
    definition_id: definitionId,
    version_number: defRepo.nextVersionNumber(definitionId),
    content_format,
    content_body,
    metadata_json: input.metadata ? JSON.stringify(input.metadata) : null,
    change_summary: input.change_summary ?? null,
    created_by: input.created_by ?? null,
    published_at: null,
  })
  return defRepo.findVersionById(versionId)
}

/**
 * Edit a draft version's mutable fields. Rejects edits to published versions.
 *
 * @param {string} versionId
 * @param {object} updates content_body / metadata / change_summary / content_format
 */
export function updateDraft(versionId, updates = {}) {
  const version = getVersion(versionId)
  if (version.published_at) {
    throw new ConflictError(`version ${version.id} is published and cannot be edited`)
  }

  const writable = {}
  if (updates.content_body !== undefined)   writable.content_body = updates.content_body
  if (updates.content_format !== undefined) {
    if (!VALID_FORMATS.includes(updates.content_format)) {
      throw new ValidationError(`content_format must be one of ${VALID_FORMATS.join(', ')}`)
    }
    writable.content_format = updates.content_format
  }
  if (updates.metadata !== undefined) {
    writable.metadata_json = updates.metadata ? JSON.stringify(updates.metadata) : null
  }
  if (updates.change_summary !== undefined) writable.change_summary = updates.change_summary

  if (Object.keys(writable).length === 0) return version

  defRepo.updateVersionFields(versionId, writable)
  return defRepo.findVersionById(versionId)
}

/**
 * Publish a draft version. Sets published_at, points the definition's
 * current_version_id at it, and transitions the definition status to
 * 'published'. Rejects if already published or if the definition is archived.
 */
export function publishDraft(versionId) {
  const version = getVersion(versionId)
  if (version.published_at) {
    throw new ConflictError(`version ${version.id} is already published`)
  }
  const def = defRepo.findById(version.definition_id)
  if (!def) throw new NotFoundError('definition', version.definition_id)
  if (def.status === 'archived') {
    throw new ConflictError(`definition '${def.key}' is archived; cannot publish new versions`)
  }

  const publishedAt = new Date().toISOString()
  defRepo.updateVersionFields(versionId, { published_at: publishedAt })
  defRepo.setCurrentVersion(def.id, versionId)
  if (def.status !== 'published') {
    defRepo.updateFields(def.id, { status: 'published' })
  }
  return defRepo.findVersionById(versionId)
}

/** Get a version by id; throws NotFoundError. */
export function getVersion(versionId) {
  const version = defRepo.findVersionById(versionId)
  if (!version) throw new NotFoundError('version', versionId)
  return version
}

/** Find the current draft for a definition (or null). */
export function findDraft(definitionId) {
  return defRepo.findDraftVersion(definitionId) ?? null
}

/** List all versions for a definition (newest first). */
export function listVersions(definitionId) {
  defService.getDefinition(definitionId) // 404 if missing
  return defRepo.findVersionsByDefinition(definitionId)
}

// ─── helpers ────────────────────────────────────────────────────────────────

function currentPublished(def) {
  if (!def.current_version_id) return null
  const v = defRepo.findVersionById(def.current_version_id)
  return v?.published_at ? v : null
}
