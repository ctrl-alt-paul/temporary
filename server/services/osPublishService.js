/**
 * @module osPublishService
 * Thin wrapper around osVersionService.publishDraft that adds stale-version
 * protection: callers can pass `expected_current_version_id` and the publish
 * is rejected with a ConflictError when the definition's current published
 * version no longer matches.
 *
 * Phase 2 Task 04 — backs the POST /api/os/definition-versions/:id/publish route.
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as versionService from './osVersionService.js'
import { NotFoundError, ConflictError } from '../utils/errors.js'

/**
 * Publish a draft version, optionally guarded by an expected current
 * published version id (concurrent edit protection).
 *
 * @param {string} versionId draft version to publish
 * @param {object} [opts]
 * @param {string|null} [opts.expected_current_version_id] if supplied, the
 *   definition's current_version_id at publish time must equal this value
 *   (or both must be null for the first-ever publish), otherwise a
 *   ConflictError is thrown.
 */
export function publishVersion(versionId, opts = {}) {
  const version = versionService.getVersion(versionId)
  const definition = defRepo.findById(version.definition_id)
  if (!definition) throw new NotFoundError('definition', version.definition_id)

  if (Object.prototype.hasOwnProperty.call(opts, 'expected_current_version_id')) {
    const actual = definition.current_version_id ?? null
    const expected = opts.expected_current_version_id ?? null
    if (actual !== expected) {
      throw new ConflictError(
        `stale publish: definition '${definition.key}' current_version_id is ` +
        `'${actual ?? 'null'}', caller expected '${expected ?? 'null'}'. ` +
        `Reload and re-confirm before publishing.`
      )
    }
  }

  return versionService.publishDraft(versionId)
}
