/**
 * @module osValidationCheckSpec
 * Validator for the validation-definition check spec format consumed by
 * osValidationExecutor. Catches the silent-failure modes that an
 * unvalidated `JSON.parse` allowed: typos in `kind`, missing `id`,
 * non-object `params`, invalid `classification_on_fail`, unsupported
 * spec versions.
 *
 * Two modes share the same shape validation:
 *   - tolerant (default) — used at execute time. Bad/empty JSON returns
 *     null so the executor can fall through to its adapter bridge for
 *     legacy seeded definitions. Bad shape still throws.
 *   - strict — used at publish time. Bad JSON throws too, so the user
 *     can never publish a version they meant as a check spec but typoed.
 *
 * Phase 3 fix C — pins down the check-spec format without adding deps.
 * `validKinds` is supplied by the caller (the executor) so this module
 * does not import the executor and there's no circular dependency.
 */
import { ValidationError } from '../utils/errors.js'

/** Drift classifications mirrored from osValidationResultService. */
const VALID_CLASSIFICATIONS = [
  'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
]

const SUPPORTED_VERSIONS = new Set([1])

/**
 * Parse a definition version's content_body and return the check spec, or
 * null when no check spec is present.
 *
 * @param {string|null} body the version's content_body
 * @param {object} opts
 * @param {string[]} opts.validKinds the list of recognised check kinds
 *   (caller passes Object.keys of its CHECK_RUNNERS map)
 * @param {boolean} [opts.strict=false] when true, JSON parse failures throw
 *   instead of returning null
 * @returns {object|null} parsed spec when present and valid; null when no
 *   spec is supplied at all
 * @throws {ValidationError} when the body looks like a spec but is malformed
 */
export function parseCheckSpec(body, opts = {}) {
  if (!opts || !Array.isArray(opts.validKinds)) {
    throw new Error('parseCheckSpec requires opts.validKinds')
  }
  if (body == null || body === '') return null

  let obj
  try {
    obj = JSON.parse(body)
  } catch (err) {
    if (opts.strict) {
      throw new ValidationError(`check spec is not valid JSON: ${err.message}`)
    }
    return null
  }

  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) return null
  if (!('checks' in obj)) return null

  validateCheckSpec(obj, opts.validKinds)
  return obj
}

/**
 * Validate an already-parsed spec object. Throws ValidationError on the
 * first failure with a path-style detail (e.g. `check[2].kind`).
 *
 * @param {object} spec
 * @param {string[]} validKinds
 */
export function validateCheckSpec(spec, validKinds) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new ValidationError('check spec must be an object')
  }
  if (spec.version != null && !SUPPORTED_VERSIONS.has(spec.version)) {
    throw new ValidationError(
      `unsupported check spec version: ${spec.version} (supported: ${[...SUPPORTED_VERSIONS].join(', ')})`
    )
  }
  if (!Array.isArray(spec.checks)) {
    throw new ValidationError('check spec.checks must be an array')
  }
  spec.checks.forEach((check, i) => validateCheck(check, i, validKinds))
}

function validateCheck(check, index, validKinds) {
  const path = `check[${index}]`
  if (!check || typeof check !== 'object' || Array.isArray(check)) {
    throw new ValidationError(`${path} must be an object`)
  }
  if (typeof check.id !== 'string' || check.id.trim() === '') {
    throw new ValidationError(`${path}.id is required and must be a non-empty string`)
  }
  if (typeof check.kind !== 'string' || check.kind === '') {
    throw new ValidationError(`${path}.kind is required and must be a string`)
  }
  if (!validKinds.includes(check.kind)) {
    throw new ValidationError(
      `${path}.kind must be one of ${validKinds.join(', ')} (got '${check.kind}')`
    )
  }
  if (check.params != null && (typeof check.params !== 'object' || Array.isArray(check.params))) {
    throw new ValidationError(`${path}.params must be an object`)
  }
  if (check.classification_on_fail != null
      && !VALID_CLASSIFICATIONS.includes(check.classification_on_fail)) {
    throw new ValidationError(
      `${path}.classification_on_fail must be one of ${VALID_CLASSIFICATIONS.join(', ')} ` +
      `(got '${check.classification_on_fail}')`
    )
  }
}

export const _SUPPORTED_VERSIONS = SUPPORTED_VERSIONS
