/**
 * @module osParserContractSpec
 * Validator for parser/marker contract specs (the JSON body stored in
 * `os_definition_versions.content_body` for definitions of type
 * `parser_contract`).
 *
 * Companion to osValidationCheckSpec — same shape rules style. Catches the
 * silent-failure modes the unvalidated `JSON.parse` allowed: missing
 * contract_key/title, missing both marker_format AND pattern, malformed
 * regex pattern, wrong-type schema/failure_protocol/side_effects.
 *
 * Two modes share the same shape rules; the only difference is what
 * happens on JSON parse failure:
 *   - tolerant (default) — returns null
 *   - strict — throws ValidationError
 *
 * Wired in two places: osContractService.publishContract (when osContract
 * controls the publish flow) and osPublishService.publishVersion (when a
 * caller routes through the standard publish API for a parser_contract
 * definition). Both use strict mode.
 *
 * Phase 4.1 follow-up — same class of fix as the validation check spec
 * validator (Fix C from the earlier risk audit).
 */
import { ValidationError } from '../utils/errors.js'

/**
 * Parse a parser_contract definition's content_body and return the spec
 * object, or null when no spec is supplied.
 *
 * @param {string|null} body the version's content_body
 * @param {object} [opts]
 * @param {boolean} [opts.strict=false] when true, JSON parse failures throw
 * @returns {object|null}
 * @throws {ValidationError} when the body is present but malformed
 */
export function parseContractSpec(body, opts = {}) {
  if (body == null || body === '') {
    if (opts.strict) {
      throw new ValidationError('parser contract content_body is required')
    }
    return null
  }
  let obj
  try {
    obj = JSON.parse(body)
  } catch (err) {
    if (opts.strict) {
      throw new ValidationError(`parser contract spec is not valid JSON: ${err.message}`)
    }
    return null
  }
  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) {
    if (opts.strict) {
      throw new ValidationError('parser contract spec must be an object')
    }
    return null
  }
  validateContractSpec(obj)
  return obj
}

/**
 * Validate an already-parsed parser_contract spec object. Throws on the
 * first failure with a path-style detail.
 */
export function validateContractSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new ValidationError('parser contract spec must be an object')
  }
  if (typeof spec.contract_key !== 'string' || spec.contract_key.trim() === '') {
    throw new ValidationError('parser contract spec.contract_key is required and must be a non-empty string')
  }
  if (spec.title != null && typeof spec.title !== 'string') {
    throw new ValidationError('parser contract spec.title must be a string')
  }

  // A contract that has neither a marker_format nor a pattern is useless —
  // there's no way to detect it in agent output.
  const hasMarker = typeof spec.marker_format === 'string' && spec.marker_format.length > 0
  const hasPattern = typeof spec.pattern === 'string' && spec.pattern.length > 0
  if (!hasMarker && !hasPattern) {
    throw new ValidationError(
      'parser contract spec must include marker_format and/or pattern (a contract with neither is undetectable)'
    )
  }
  if (spec.marker_format != null && typeof spec.marker_format !== 'string') {
    throw new ValidationError('parser contract spec.marker_format must be a string')
  }

  // If a regex pattern is supplied, compile it eagerly so typos are caught
  // at publish time instead of at the next runtime parse.
  if (spec.pattern != null) {
    if (typeof spec.pattern !== 'string') {
      throw new ValidationError('parser contract spec.pattern must be a string')
    }
    try {
      // eslint-disable-next-line no-new
      new RegExp(spec.pattern)
    } catch (err) {
      throw new ValidationError(`parser contract spec.pattern is not a valid regex: ${err.message}`)
    }
  }

  // schema may be an object OR an array (BUG_FIXES is array-shaped).
  if (spec.schema != null) {
    if (typeof spec.schema !== 'object') {
      throw new ValidationError('parser contract spec.schema must be an object or array')
    }
  }

  for (const field of ['failure_protocol', 'side_effects']) {
    const value = spec[field]
    if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
      throw new ValidationError(`parser contract spec.${field} must be an object`)
    }
  }

  if (spec.parsed_by != null && typeof spec.parsed_by !== 'string') {
    throw new ValidationError('parser contract spec.parsed_by must be a string')
  }

  if (spec.owner_domain != null && typeof spec.owner_domain !== 'string') {
    throw new ValidationError('parser contract spec.owner_domain must be a string')
  }
}
