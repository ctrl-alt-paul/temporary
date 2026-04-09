/**
 * @module osPublishService
 * Thin wrapper around osVersionService.publishDraft that adds three safety
 * checks before delegating to the lifecycle service:
 *
 *   1. Stale-version protection — callers can pass `expected_current_version_id`
 *      and the publish is rejected with a ConflictError when the definition's
 *      current published version no longer matches.
 *   2. Validation check-spec guard — when publishing a `validation`
 *      definition whose draft content_body looks like a check spec, run the
 *      strict-mode parser. Bad JSON or malformed shape is rejected with a
 *      ValidationError. Phase 1 seeded definitions whose content_body is
 *      just metadata (no `checks` key) still publish cleanly.
 *   3. Parser-contract spec guard — when publishing a `parser_contract`
 *      definition, run the strict-mode contract spec parser. Catches missing
 *      contract_key, missing both marker_format and pattern, malformed regex,
 *      wrong-type schema/failure_protocol/side_effects.
 *
 * Phase 2 Task 04 (publish lifecycle) + Phase 3 fix C (validation spec guard)
 * + Phase 4.1 follow-up fix (parser-contract spec guard).
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as versionService from './osVersionService.js'
import { parseCheckSpec } from './osValidationCheckSpec.js'
import { parseContractSpec } from './osParserContractSpec.js'
import { CHECK_KINDS } from './osValidationExecutor.js'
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

  if (definition.definition_type === 'validation') {
    // Strict mode: throws on bad JSON OR bad spec shape. Returns null when
    // the body has no `checks` key (Phase 1 metadata-only seeds), which
    // is the tolerant case we deliberately allow through.
    parseCheckSpec(version.content_body, { validKinds: CHECK_KINDS, strict: true })
  } else if (definition.definition_type === 'parser_contract') {
    // Strict mode: contract specs MUST have contract_key + marker_format
    // and/or pattern. Catches malformed regex too.
    parseContractSpec(version.content_body, { strict: true })
  }

  return versionService.publishDraft(versionId)
}
