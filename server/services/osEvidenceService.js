/**
 * @module osEvidenceService
 * High-level lifecycle for the canonical attempt + artifact evidence layer.
 *
 * Phase 3 Task 01 — additive only. Existing runtime services
 * (taskRunnerService, validationService, marketValidationService, ...) are
 * unchanged; this service is the inbound API the engine normalisers
 * (Task 02) and validation executor (Task 04) will write through.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-3-evidence-runtime/01-create-canonical-attempts-and-artifacts-layer.md
 */
import { randomUUID } from 'node:crypto'
import * as attemptRepo from '../repos/osAttemptRepo.js'
import * as artifactRepo from '../repos/osArtifactRepo.js'
import * as validationResultRepo from '../repos/osValidationResultRepo.js'
import * as storage from './osArtifactStorage.js'
import { getDb } from '../db/sqlite.js'
import { NotFoundError, ValidationError, ConflictError } from '../utils/errors.js'

const VALID_SOURCE_TYPES = [
  'task', 'validation_run', 'project_chat', 'idea_chat', 'scan',
  'manual_work', 'gate_review', 'scheduled_job',
]
const VALID_ENGINE_TYPES = ['openclaw', 'claude-cli', 'cursor', 'manual', 'system']
const VALID_STATUSES = ['running', 'completed', 'failed', 'cancelled', 'partial']
const VALID_ARTIFACT_TYPES = [
  'session_transcript', 'jsonl_log', 'stdout_log', 'stderr_log',
  'final_message', 'git_diff', 'test_report', 'file_manifest',
  'parser_output', 'search_results', 'validation_result', 'cost_record',
]

const EXCERPT_MAX = 500

/**
 * Start a new canonical attempt. Returns the inserted row.
 *
 * @param {object} input
 * @param {string} input.source_type — task|validation_run|project_chat|idea_chat|scan|manual_work|gate_review|scheduled_job
 * @param {string} [input.source_id]
 * @param {string} [input.project_id]
 * @param {string} [input.department_id]
 * @param {string} [input.stage]
 * @param {string} [input.engine_type]
 * @param {string} [input.engine_name]
 * @param {string} [input.model_used]
 * @param {string} [input.session_ref]
 * @param {string} [input.summary]
 */
export function startAttempt(input) {
  if (!input?.source_type) throw new ValidationError('source_type is required')
  if (!VALID_SOURCE_TYPES.includes(input.source_type)) {
    throw new ValidationError(`source_type must be one of ${VALID_SOURCE_TYPES.join(', ')}`)
  }
  if (input.engine_type && !VALID_ENGINE_TYPES.includes(input.engine_type)) {
    throw new ValidationError(`engine_type must be one of ${VALID_ENGINE_TYPES.join(', ')}`)
  }

  const id = randomUUID()
  attemptRepo.create({
    id,
    source_type: input.source_type,
    source_id: input.source_id ?? null,
    project_id: input.project_id ?? null,
    department_id: input.department_id ?? null,
    stage: input.stage ?? null,
    engine_type: input.engine_type ?? null,
    engine_name: input.engine_name ?? null,
    model_used: input.model_used ?? null,
    session_ref: input.session_ref ?? null,
    summary: input.summary ?? null,
    status: 'running',
    cost_usd: 0,
  })
  return attemptRepo.findById(id)
}

/** Mark an attempt as completed. */
export function completeAttempt(id, fields = {}) {
  return finishAttempt(id, 'completed', fields)
}

/** Mark an attempt as failed with a `failure_reason`. */
export function failAttempt(id, fields = {}) {
  return finishAttempt(id, 'failed', fields)
}

/** Mark an attempt as cancelled (e.g. user-stopped). */
export function cancelAttempt(id, fields = {}) {
  return finishAttempt(id, 'cancelled', fields)
}

/** Mark an attempt as partial (e.g. completed with caveats / nudge timeout). */
export function markPartial(id, fields = {}) {
  return finishAttempt(id, 'partial', fields)
}

/** Update an attempt's mutable fields without changing status. */
export function updateAttempt(id, updates) {
  getAttempt(id) // 404 guard
  const writable = pickWritable(updates)
  if (Object.keys(writable).length === 0) return getAttempt(id)
  attemptRepo.updateFields(id, writable)
  return attemptRepo.findById(id)
}

/** Fetch an attempt by id. */
export function getAttempt(id) {
  const row = attemptRepo.findById(id)
  if (!row) throw new NotFoundError('attempt', id)
  return row
}

/** List attempts with optional filters. */
export function listAttempts(filters = {}) {
  return attemptRepo.listAll(filters)
}

/** Find attempts that originated from a given source row. */
export function findAttemptsForSource(sourceType, sourceId) {
  if (!VALID_SOURCE_TYPES.includes(sourceType)) {
    throw new ValidationError(`source_type must be one of ${VALID_SOURCE_TYPES.join(', ')}`)
  }
  return attemptRepo.findBySource(sourceType, sourceId)
}

// ─── Artifacts ──────────────────────────────────────────────────────────────

/**
 * Attach an artifact to an attempt. The storage strategy depends on
 * `storage_type`:
 *  - `db`: stores `excerpt` only (no file). For small payloads.
 *  - `file`: writes the supplied `content` to the attempt directory and
 *    stores the relative path in `path_or_ref`. For large transcripts/logs.
 *  - `ref`: stores an opaque pointer (e.g. OC session key) in `path_or_ref`
 *    without copying the underlying data.
 *
 * @param {string} attemptId
 * @param {object} input
 * @param {string} input.artifact_type
 * @param {'db'|'file'|'ref'} input.storage_type
 * @param {string} [input.content] full body — required for storage_type='file'
 * @param {string} [input.path_or_ref] required for storage_type='ref'
 * @param {string} [input.filename] override default filename for file storage
 * @param {string} [input.mime_type]
 * @param {string} [input.excerpt] short preview (auto-derived from content if absent)
 * @param {object} [input.metadata]
 */
export function attachArtifact(attemptId, input) {
  getAttempt(attemptId) // 404 guard
  if (!VALID_ARTIFACT_TYPES.includes(input?.artifact_type)) {
    throw new ValidationError(`artifact_type must be one of ${VALID_ARTIFACT_TYPES.join(', ')}`)
  }
  if (!['db', 'file', 'ref'].includes(input?.storage_type)) {
    throw new ValidationError("storage_type must be 'db', 'file', or 'ref'")
  }

  let path_or_ref = input.path_or_ref ?? null
  let excerpt = input.excerpt ?? null

  if (input.storage_type === 'file') {
    if (input.content == null) {
      throw new ValidationError("content is required when storage_type='file'")
    }
    const filename = input.filename ?? storage.defaultFilenameForType(input.artifact_type)
    path_or_ref = storage.writeArtifactFile(attemptId, filename, input.content)
    if (excerpt == null) excerpt = deriveExcerpt(input.content)
  } else if (input.storage_type === 'db') {
    if (input.content != null && excerpt == null) excerpt = deriveExcerpt(input.content)
  } else if (input.storage_type === 'ref') {
    if (!path_or_ref) {
      throw new ValidationError("path_or_ref is required when storage_type='ref'")
    }
  }

  const id = randomUUID()
  artifactRepo.create({
    id,
    attempt_id: attemptId,
    artifact_type: input.artifact_type,
    storage_type: input.storage_type,
    path_or_ref,
    mime_type: input.mime_type ?? null,
    excerpt,
    metadata_json: input.metadata ? JSON.stringify(input.metadata) : null,
  })
  return artifactRepo.findById(id)
}

/** List artifacts for an attempt. */
export function listArtifacts(attemptId) {
  getAttempt(attemptId)
  return artifactRepo.findByAttemptId(attemptId)
}

/** List artifacts for an attempt, filtered by type. */
export function findArtifactsByType(attemptId, artifactType) {
  getAttempt(attemptId)
  return artifactRepo.findByAttemptAndType(attemptId, artifactType)
}

/**
 * Delete all canonical evidence tied to a task — i.e. every os_attempts row
 * whose source_id points at one of the task's task_run_attempts, plus the
 * os_artifacts and os_validation_results rows attached to each of those
 * attempts. Used by reset + send-back flows that wipe a task's run history.
 *
 * Must be called BEFORE the underlying `task_run_attempts` rows are
 * deleted, because we resolve the source_id → task_run_attempts linkage
 * through the live table.
 *
 * Returns a small counts object for audit logging.
 */
export function deleteEvidenceForTask(taskId) {
  if (!taskId) return { attempts: 0, artifacts: 0, validationResults: 0 }
  const db = getDb()

  // Grab every task_run_attempts.id for this task before any deletions happen.
  const tras = db.prepare('SELECT id FROM task_run_attempts WHERE task_id = ?').all(taskId)
  if (tras.length === 0) return { attempts: 0, artifacts: 0, validationResults: 0 }

  const placeholders = tras.map(() => '?').join(',')
  const traIds = tras.map(t => t.id)

  // Matching os_attempts for those task_run_attempts rows.
  const osa = db.prepare(
    `SELECT id FROM os_attempts WHERE source_type = 'task' AND source_id IN (${placeholders})`
  ).all(...traIds)

  let artifactCount = 0
  let validationCount = 0
  for (const row of osa) {
    // Artifact cascade first, then validation results, then the attempt row.
    const beforeArt = db.prepare('SELECT COUNT(*) c FROM os_artifacts WHERE attempt_id = ?').get(row.id)?.c || 0
    artifactRepo.deleteByAttemptId(row.id)
    artifactCount += beforeArt

    const beforeVr = db.prepare('SELECT COUNT(*) c FROM os_validation_results WHERE attempt_id = ?').get(row.id)?.c || 0
    validationResultRepo.deleteByAttemptId(row.id)
    validationCount += beforeVr

    attemptRepo.deleteById(row.id)
  }

  return { attempts: osa.length, artifacts: artifactCount, validationResults: validationCount }
}

/**
 * Read the on-disk content of a `file` artifact. For `db` artifacts the
 * excerpt is the canonical body and this function throws.
 */
export function readArtifactContent(artifactId) {
  const row = artifactRepo.findById(artifactId)
  if (!row) throw new NotFoundError('artifact', artifactId)
  if (row.storage_type !== 'file') {
    throw new ValidationError(`artifact ${artifactId} is not file-backed (storage_type='${row.storage_type}')`)
  }
  return storage.readArtifactFile(row.path_or_ref)
}

// ─── helpers ────────────────────────────────────────────────────────────────

/**
 * Status-machine guard for terminal transitions.
 *
 * Rules:
 *  - running → any terminal status is allowed
 *  - terminal → same terminal is allowed (idempotent re-call by retrying callers)
 *  - terminal → different terminal is rejected with ConflictError, because
 *    silently overwriting a completed attempt with a failure (or vice versa)
 *    loses canonical evidence and masks runtime bugs
 */
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'partial'])

function finishAttempt(id, status, fields) {
  if (!VALID_STATUSES.includes(status)) {
    throw new ValidationError(`invalid terminal status '${status}'`)
  }
  const current = getAttempt(id) // 404 guard
  if (TERMINAL_STATUSES.has(current.status) && current.status !== status) {
    throw new ConflictError(
      `attempt ${id} is already in terminal status '${current.status}'; ` +
      `refusing to overwrite with '${status}'`
    )
  }
  const writable = pickWritable(fields)
  writable.status = status
  if (!writable.finished_at) writable.finished_at = new Date().toISOString()
  attemptRepo.updateFields(id, writable)
  return attemptRepo.findById(id)
}

function pickWritable(fields = {}) {
  const out = {}
  const allowed = [
    'engine_type', 'engine_name', 'model_used', 'session_ref',
    'summary', 'failure_reason', 'cost_usd', 'finished_at',
    'department_id', 'stage', 'project_id',
  ]
  for (const k of allowed) {
    if (fields[k] !== undefined) out[k] = fields[k]
  }
  return out
}

function deriveExcerpt(content) {
  if (typeof content !== 'string') return null
  if (content.length <= EXCERPT_MAX) return content
  return content.slice(0, EXCERPT_MAX) + '…'
}
