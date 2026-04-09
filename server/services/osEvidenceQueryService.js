/**
 * @module osEvidenceQueryService
 * Read-only query service for the OS evidence layer (os_attempts +
 * os_artifacts + os_validation_results). Companion to osInventoryQueryService;
 * powers the /api/os/attempts/* and /api/os/definitions/:id/{attempts,
 * validation-summary} endpoints.
 *
 * Phase 4.2 — backs the Evidence and Validation tabs on the Playbooks
 * detail page. Read-only; no mutation. Pure mappers normalise the legacy
 * row shape into stable response envelopes.
 */
import * as evidenceService from './osEvidenceService.js'
import * as resultService from './osValidationResultService.js'
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as attemptRepo from '../repos/osAttemptRepo.js'
import * as artifactRepo from '../repos/osArtifactRepo.js'
import * as resultRepo from '../repos/osValidationResultRepo.js'
import { NotFoundError } from '../utils/errors.js'

const RECENT_FAILURE_LIMIT = 10

// ─── attempts list / detail ────────────────────────────────────────────────

/** List attempts with optional filters: source_type, project_id, engine_type, status, since, until. */
export function listAttempts(filters = {}) {
  const repoFilters = {}
  if (filters.source_type) repoFilters.source_type = filters.source_type
  if (filters.source_id)   repoFilters.source_id = filters.source_id
  if (filters.project_id)  repoFilters.project_id = filters.project_id
  if (filters.engine_type) repoFilters.engine_type = filters.engine_type
  if (filters.status)      repoFilters.status = filters.status
  let rows = evidenceService.listAttempts(repoFilters)
  rows = filterByDateRange(rows, filters.since, filters.until)
  return { attempts: rows.map(toAttemptSummary) }
}

/** Attempt detail with embedded artifacts + validation results. */
export function getAttemptDetail(attemptId) {
  const attempt = attemptRepo.findById(attemptId)
  if (!attempt) throw new NotFoundError('attempt', attemptId)
  return {
    attempt: toAttemptSummary(attempt),
    artifacts: artifactRepo.findByAttemptId(attempt.id).map(toArtifactSummary),
    validation_results: resultRepo.findByAttemptId(attempt.id).map(toValidationResult),
  }
}

// ─── per-definition views ──────────────────────────────────────────────────

/**
 * Attempts that have at least one validation_result for this definition.
 * For Phase 4.2 "linked" means "scored by this validation definition";
 * playbook/prompt definitions return empty until the executor runs against
 * attempts using them. Filterable by engine, status, date range.
 */
export function listAttemptsForDefinition(definitionId, filters = {}) {
  const def = defRepo.findById(definitionId)
  if (!def) throw new NotFoundError('definition', definitionId)

  const results = resultRepo.findByDefinitionId(definitionId)
  const attemptIds = [...new Set(results.map(r => r.attempt_id))]
  let rows = attemptIds
    .map(id => attemptRepo.findById(id))
    .filter(Boolean)

  if (filters.engine_type) rows = rows.filter(r => r.engine_type === filters.engine_type)
  if (filters.status)      rows = rows.filter(r => r.status === filters.status)
  rows = filterByDateRange(rows, filters.since, filters.until)
  rows.sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))

  // Attach a brief result summary so the UI can render status pills inline.
  const resultsByAttempt = groupBy(results, r => r.attempt_id)
  return {
    definition_id: definitionId,
    attempts: rows.map(row => ({
      ...toAttemptSummary(row),
      result_summary: summariseResultsForAttempt(resultsByAttempt.get(row.id) ?? []),
    })),
  }
}

/**
 * Validation summary: status breakdown + classification breakdown +
 * the most recent failures (with attempt context). Reuses
 * osValidationResultService aggregates and adds the recent-failures rollup.
 */
export function getValidationSummary(definitionId) {
  const def = defRepo.findById(definitionId)
  if (!def) throw new NotFoundError('definition', definitionId)

  const status = resultService.getStatusBreakdown(definitionId)
  const classification = resultService.getClassificationBreakdown(definitionId)
  const recentFailures = resultRepo
    .listAll({ validation_definition_id: definitionId, status: 'failed' })
    .slice(0, RECENT_FAILURE_LIMIT)
    .map(toValidationResultWithAttempt)

  return {
    definition_id: definitionId,
    status,
    classification,
    recent_failures: recentFailures,
  }
}

// ─── single artifact / result ──────────────────────────────────────────────

export function getArtifactDetail(artifactId) {
  const artifact = artifactRepo.findById(artifactId)
  if (!artifact) throw new NotFoundError('artifact', artifactId)
  return { artifact: toArtifactSummary(artifact) }
}

export function getValidationResultDetail(resultId) {
  const row = resultRepo.findById(resultId)
  if (!row) throw new NotFoundError('validation_result', resultId)
  return { validation_result: toValidationResult(row) }
}

// ─── shape mappers ─────────────────────────────────────────────────────────

function toAttemptSummary(row) {
  return {
    id: row.id,
    source_type: row.source_type,
    source_id: row.source_id,
    project_id: row.project_id,
    department_id: row.department_id,
    stage: row.stage,
    engine_type: row.engine_type,
    engine_name: row.engine_name,
    model_used: row.model_used,
    status: row.status,
    started_at: row.started_at,
    finished_at: row.finished_at,
    session_ref: row.session_ref,
    summary: row.summary,
    failure_reason: row.failure_reason,
    cost_usd: row.cost_usd,
  }
}

function toArtifactSummary(row) {
  return {
    id: row.id,
    attempt_id: row.attempt_id,
    artifact_type: row.artifact_type,
    storage_type: row.storage_type,
    path_or_ref: row.path_or_ref,
    mime_type: row.mime_type,
    excerpt: row.excerpt,
    metadata: row.metadata_json ? safeParse(row.metadata_json) : null,
    created_at: row.created_at,
  }
}

function toValidationResult(row) {
  return {
    id: row.id,
    attempt_id: row.attempt_id,
    validation_definition_id: row.validation_definition_id,
    status: row.status,
    classification: row.classification,
    alignment_score: row.alignment_score,
    confidence_score: row.confidence_score,
    summary: row.summary,
    deviations: row.deviations_json ? safeParse(row.deviations_json) : null,
    missing_evidence: row.missing_evidence_json ? safeParse(row.missing_evidence_json) : null,
    recommended_action: row.recommended_action_json ? safeParse(row.recommended_action_json) : null,
    created_at: row.created_at,
  }
}

function toValidationResultWithAttempt(row) {
  const attempt = attemptRepo.findById(row.attempt_id)
  return {
    ...toValidationResult(row),
    attempt: attempt ? toAttemptSummary(attempt) : null,
  }
}

// ─── helpers ───────────────────────────────────────────────────────────────

function filterByDateRange(rows, since, until) {
  if (!since && !until) return rows
  return rows.filter(r => {
    if (since && (r.started_at ?? '') < since) return false
    if (until && (r.started_at ?? '') > until) return false
    return true
  })
}

function summariseResultsForAttempt(results) {
  if (results.length === 0) return null
  const first = results[0]
  return {
    count: results.length,
    latest_status: first.status,
    latest_classification: first.classification,
  }
}

function groupBy(rows, keyFn) {
  const map = new Map()
  for (const row of rows) {
    const key = keyFn(row)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(row)
  }
  return map
}

function safeParse(json) {
  try { return JSON.parse(json) } catch { return null }
}
