/**
 * @module osValidationResultService
 * Structured per-attempt validation result lifecycle and aggregate queries.
 *
 * Phase 3 Task 03 — additive only. The validation executor (Phase 3 Task 04)
 * is the primary writer; manual callers can also record results when a
 * human reviewer disagrees with the machine assessment.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-3-evidence-runtime/03-implement-structured-validation-result-layer.md
 */
import { randomUUID } from 'node:crypto'
import * as resultRepo from '../repos/osValidationResultRepo.js'
import * as attemptRepo from '../repos/osAttemptRepo.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

const VALID_STATUSES = ['passed', 'failed', 'partial', 'not_evaluable']
const VALID_CLASSIFICATIONS = [
  'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
]

/**
 * Record a structured validation result against an attempt.
 *
 * @param {object} input
 * @param {string} input.attempt_id
 * @param {string} input.validation_definition_id must reference a definition with type='validation'
 * @param {'passed'|'failed'|'partial'|'not_evaluable'} input.status
 * @param {string} [input.classification] one of execution_issue|playbook_gap|validation_gap|prompt_gap|infra_issue
 * @param {number} [input.alignment_score] 0..1
 * @param {number} [input.confidence_score] 0..1
 * @param {string} [input.summary] human-readable
 * @param {object[]} [input.deviations]
 * @param {object[]} [input.missing_evidence]
 * @param {object} [input.recommended_action]
 */
export function recordResult(input) {
  if (!input?.attempt_id) throw new ValidationError('attempt_id is required')
  if (!input?.validation_definition_id) throw new ValidationError('validation_definition_id is required')
  if (!VALID_STATUSES.includes(input.status)) {
    throw new ValidationError(`status must be one of ${VALID_STATUSES.join(', ')}`)
  }
  if (input.classification != null && !VALID_CLASSIFICATIONS.includes(input.classification)) {
    throw new ValidationError(`classification must be one of ${VALID_CLASSIFICATIONS.join(', ')}`)
  }
  assertInUnitRange(input.alignment_score, 'alignment_score')
  assertInUnitRange(input.confidence_score, 'confidence_score')
  if (!attemptRepo.findById(input.attempt_id)) {
    throw new NotFoundError('attempt', input.attempt_id)
  }
  const def = defRepo.findById(input.validation_definition_id)
  if (!def) throw new NotFoundError('definition', input.validation_definition_id)
  if (def.definition_type !== 'validation') {
    throw new ValidationError(
      `validation_definition_id must reference a definition with type='validation' (got '${def.definition_type}')`
    )
  }

  const id = randomUUID()
  resultRepo.create({
    id,
    attempt_id: input.attempt_id,
    validation_definition_id: input.validation_definition_id,
    status: input.status,
    classification: input.classification ?? null,
    alignment_score: input.alignment_score ?? null,
    confidence_score: input.confidence_score ?? null,
    summary: input.summary ?? null,
    deviations_json: input.deviations ? JSON.stringify(input.deviations) : null,
    missing_evidence_json: input.missing_evidence ? JSON.stringify(input.missing_evidence) : null,
    recommended_action_json: input.recommended_action ? JSON.stringify(input.recommended_action) : null,
  })
  return resultRepo.findById(id)
}

/** Fetch a single result by id. */
export function getResult(id) {
  const row = resultRepo.findById(id)
  if (!row) throw new NotFoundError('validation_result', id)
  return row
}

/** All results recorded against an attempt (oldest first). */
export function getResultsForAttempt(attemptId) {
  if (!attemptRepo.findById(attemptId)) throw new NotFoundError('attempt', attemptId)
  return resultRepo.findByAttemptId(attemptId)
}

/** All results produced by a validation definition (newest first). */
export function getResultsForDefinition(definitionId, filters = {}) {
  const def = defRepo.findById(definitionId)
  if (!def) throw new NotFoundError('definition', definitionId)
  return resultRepo.listAll({
    validation_definition_id: definitionId,
    status: filters.status,
    classification: filters.classification,
  })
}

/**
 * Status breakdown for a validation definition. Returns an object with counts
 * for each status plus a derived `pass_rate` (passed / total — null when
 * total = 0).
 */
export function getStatusBreakdown(definitionId) {
  if (!defRepo.findById(definitionId)) throw new NotFoundError('definition', definitionId)
  const counts = { passed: 0, failed: 0, partial: 0, not_evaluable: 0 }
  for (const row of resultRepo.countByStatusForDefinition(definitionId)) {
    counts[row.status] = row.count
  }
  const total = counts.passed + counts.failed + counts.partial + counts.not_evaluable
  return {
    counts,
    total,
    pass_rate: total > 0 ? counts.passed / total : null,
    failure_rate: total > 0 ? counts.failed / total : null,
  }
}

/**
 * Drift classification breakdown for a validation definition. Returns counts
 * for each of the 5 classifications plus a `total_classified` count
 * (excludes NULL classifications).
 */
export function getClassificationBreakdown(definitionId) {
  if (!defRepo.findById(definitionId)) throw new NotFoundError('definition', definitionId)
  const counts = {
    execution_issue: 0, playbook_gap: 0, validation_gap: 0,
    prompt_gap: 0, infra_issue: 0,
  }
  for (const row of resultRepo.countByClassificationForDefinition(definitionId)) {
    counts[row.classification] = row.count
  }
  return {
    counts,
    total_classified: Object.values(counts).reduce((a, b) => a + b, 0),
  }
}

export const _VALID_STATUSES = VALID_STATUSES
export const _VALID_CLASSIFICATIONS = VALID_CLASSIFICATIONS

// ─── helpers ────────────────────────────────────────────────────────────────

/**
 * Reject scores outside the [0, 1] unit range. Both `alignment_score` and
 * `confidence_score` are documented as fractions in
 * docs/validation_playbooks_prompts_os/09-data-model-and-storage.md;
 * downstream UIs and aggregations assume that contract.
 */
function assertInUnitRange(value, fieldName) {
  if (value == null) return
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new ValidationError(`${fieldName} must be a number`)
  }
  if (value < 0 || value > 1) {
    throw new ValidationError(`${fieldName} must be between 0 and 1 (got ${value})`)
  }
}
