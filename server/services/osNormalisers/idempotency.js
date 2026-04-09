/**
 * @module osNormalisers/idempotency
 * Find-or-create helpers shared by every engine/source normaliser. The
 * normalisers themselves stay tiny and declarative; idempotency lives here.
 *
 * Idempotency contract:
 *   - findOrCreateAttempt: scoped by (source_type, source_id). Returns the
 *     existing attempt unchanged when one is found. Creates a new attempt
 *     when none exists. Optionally patches mutable fields on existing rows
 *     via `merge: true`.
 *   - findOrCreateArtifact: scoped by (attempt_id, artifact_type). Skips
 *     creation when an artifact of that type already exists for the attempt.
 *
 * The helpers exist so a normaliser can be re-run against the same legacy
 * row without producing duplicates.
 */
import * as evidence from '../osEvidenceService.js'
import * as attemptRepo from '../../repos/osAttemptRepo.js'

/**
 * Find or create a canonical os_attempt for a (source_type, source_id) tuple.
 *
 * @param {string} sourceType
 * @param {string} sourceId
 * @param {object} fields fields passed to startAttempt on first creation,
 *   or merged onto the existing row when `merge` is true
 * @param {object} [opts]
 * @param {boolean} [opts.merge=false] update mutable fields on existing rows
 * @param {'completed'|'failed'|'cancelled'|'partial'|null} [opts.terminate]
 *   if supplied AND the attempt is freshly created (or merge=true), apply
 *   the terminal status via the matching service helper
 */
export function findOrCreateAttempt(sourceType, sourceId, fields = {}, opts = {}) {
  if (!sourceId) {
    // Without a source_id we can't dedupe; just create.
    return create(sourceType, sourceId, fields, opts)
  }
  const existing = evidence.findAttemptsForSource(sourceType, sourceId)
  if (existing.length > 0) {
    let row = existing[0]
    if (opts.merge) {
      const writable = stripImmutable(fields)
      if (Object.keys(writable).length > 0) {
        evidence.updateAttempt(row.id, writable)
        row = attemptRepo.findById(row.id)
      }
    }
    return row
  }
  return create(sourceType, sourceId, fields, opts)
}

/**
 * Create at most one artifact of a given `artifact_type` per attempt. Skips
 * creation when an artifact of that type already exists.
 *
 * @returns {{ artifact: object, action: 'created'|'skipped' }}
 */
export function findOrCreateArtifact(attemptId, artifactSpec) {
  const existing = evidence.findArtifactsByType(attemptId, artifactSpec.artifact_type)
  if (existing.length > 0) {
    return { artifact: existing[0], action: 'skipped' }
  }
  const artifact = evidence.attachArtifact(attemptId, artifactSpec)
  return { artifact, action: 'created' }
}

// ─── helpers ────────────────────────────────────────────────────────────────

function create(sourceType, sourceId, fields, opts) {
  const attempt = evidence.startAttempt({
    source_type: sourceType,
    source_id: sourceId ?? null,
    project_id: fields.project_id ?? null,
    department_id: fields.department_id ?? null,
    stage: fields.stage ?? null,
    engine_type: fields.engine_type ?? null,
    engine_name: fields.engine_name ?? null,
    model_used: fields.model_used ?? null,
    session_ref: fields.session_ref ?? null,
    summary: fields.summary ?? null,
  })
  const post = stripImmutable(fields)
  if (Object.keys(post).length > 0) {
    evidence.updateAttempt(attempt.id, post)
  }
  if (opts.terminate) {
    return applyTerminal(attempt.id, opts.terminate, fields)
  }
  return attemptRepo.findById(attempt.id)
}

function applyTerminal(attemptId, terminal, fields) {
  const args = {
    summary: fields.summary ?? null,
    cost_usd: fields.cost_usd,
    failure_reason: fields.failure_reason,
    finished_at: fields.finished_at,
  }
  switch (terminal) {
    case 'completed': return evidence.completeAttempt(attemptId, args)
    case 'failed':    return evidence.failAttempt(attemptId, args)
    case 'cancelled': return evidence.cancelAttempt(attemptId, args)
    case 'partial':   return evidence.markPartial(attemptId, args)
    default:          return attemptRepo.findById(attemptId)
  }
}

function stripImmutable(fields) {
  const writable = {}
  // finished_at is included so merge mode in findOrCreateAttempt can update
  // an attempt's terminal timestamp without silently dropping it.
  // osEvidenceService.pickWritable already accepts finished_at on updates,
  // so this matches the underlying contract.
  const allowed = [
    'engine_type', 'engine_name', 'model_used', 'session_ref',
    'summary', 'failure_reason', 'cost_usd', 'finished_at',
    'department_id', 'stage', 'project_id',
  ]
  for (const k of allowed) {
    if (fields[k] !== undefined) writable[k] = fields[k]
  }
  return writable
}
