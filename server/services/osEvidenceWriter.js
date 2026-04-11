/**
 * @module server/services/osEvidenceWriter
 * Safe invocation surface for evidence normalisers at runtime completion hooks.
 *
 * All exported functions are fire-and-forget: they catch all errors and log
 * them, guaranteeing that a normaliser failure cannot fail the underlying
 * task/scan/job. Each call site is gated by an env-var toggle in config.js,
 * so the whole Phase 5 evidence layer can be disabled at runtime without a
 * deploy.
 *
 * Additive only — the normalisers write to `os_attempts` + `os_artifacts`
 * alongside legacy storage (`task_run_attempts`, `scan_runs`, `job_run_log`).
 * Existing execution paths (taskRunnerService, cliTaskRunner, scanExecutionService,
 * jobRunLogService) keep their current storage contracts exactly.
 */
import { readFileSync, existsSync } from 'node:fs'
import { EVIDENCE_TOGGLES } from '../config.js'
import { getDb } from '../db/sqlite.js'
import { getTranscriptPath } from './transcriptService.js'
import {
  normaliseClaudeCliAttempt,
  normaliseCursorAttempt,
  normaliseOpenClawAttempt,
  normaliseScanRun,
  normaliseScheduledJobRun,
} from './osNormalisers/index.js'

/** Run `fn` and swallow any error after logging. Returns null on failure. */
function safe(label, fn) {
  try {
    return fn()
  } catch (err) {
    console.error(`[osEvidenceWriter] ${label} failed: ${err?.message || err}`)
    return null
  }
}

/**
 * Hydrate a `task_run_attempts` row with the columns the normalisers expect:
 *   - project_id, department_id, stage — from the parent `tasks` row
 *   - result_text, files_json, validation_json — from the most recent
 *     `task_deliverables` row for the same task (the attempt row itself
 *     only stores tokens/cost/status; the content lives on the deliverable).
 *
 * Returns null when the attempt row cannot be found.
 */
function loadEnrichedAttempt(attemptId) {
  const db = getDb()
  const row = db.prepare(`
    SELECT a.*, t.project_id, t.department_id, t.stage
    FROM task_run_attempts a
    LEFT JOIN tasks t ON t.id = a.task_id
    WHERE a.id = ?
  `).get(attemptId)
  if (!row) return null

  if (row.task_id) {
    const deliverable = db.prepare(`
      SELECT content, files_json, validation_json
      FROM task_deliverables
      WHERE task_id = ?
      ORDER BY created_at DESC LIMIT 1
    `).get(row.task_id)
    if (deliverable) {
      row.result_text = row.result_text ?? deliverable.content ?? null
      row.files_json = row.files_json ?? deliverable.files_json ?? null
      row.validation_json = row.validation_json ?? deliverable.validation_json ?? null
    }
  }

  return row
}

/**
 * Record a CLI engine attempt (Claude Code or Cursor) as canonical evidence.
 * Dispatches to the correct normaliser based on `engine`. Best-effort transcript
 * copy: reads the JSONL file off disk if present and passes it through.
 *
 * @param {string} attemptId — task_run_attempts.id
 * @param {object} ctx
 * @param {string} ctx.engine — 'claude-code' | 'cursor' (others skipped)
 * @param {string} ctx.taskId — tasks.id, used to locate the transcript file
 * @param {number} ctx.attempt — attempt number (1-based)
 */
export function recordCliAttemptEvidence(attemptId, ctx = {}) {
  if (!EVIDENCE_TOGGLES.cli) return null
  return safe('recordCliAttemptEvidence', () => {
    const row = loadEnrichedAttempt(attemptId)
    if (!row) return null

    if (ctx.engine === 'cursor') {
      return normaliseCursorAttempt(row)
    }

    // Default path: Claude Code. Skip unknown engines (e.g. codex) until
    // a dedicated normaliser lands — the prefix check in the claude-cli
    // normaliser would otherwise throw.
    if (ctx.engine && ctx.engine !== 'claude-code') {
      return null
    }

    let transcriptContent = null
    let transcriptPath = null
    try {
      transcriptPath = getTranscriptPath(ctx.taskId, ctx.attempt || 1)
      if (existsSync(transcriptPath)) {
        transcriptContent = readFileSync(transcriptPath, 'utf8')
      }
    } catch {
      // Transcript is best-effort; failure here falls through to a ref artifact.
    }

    return normaliseClaudeCliAttempt(row, {
      transcript_content: transcriptContent,
      transcript_path: transcriptPath,
    })
  })
}

/**
 * Record an OpenClaw-orchestrator task attempt as canonical evidence.
 * Reads the terminal `task_run_attempts` row (joined with tasks) and invokes
 * the openclaw normaliser. The caller has already decided this is an OpenClaw
 * attempt — we trust that and do not sniff the session_key format here.
 */
export function recordOpenClawAttemptEvidence(attemptId) {
  if (!EVIDENCE_TOGGLES.openclaw) return null
  return safe('recordOpenClawAttemptEvidence', () => {
    const row = loadEnrichedAttempt(attemptId)
    if (!row) return null
    return normaliseOpenClawAttempt(row)
  })
}

/** Record a discovery scan run as canonical evidence. */
export function recordScanEvidence(scanRunId) {
  if (!EVIDENCE_TOGGLES.scan) return null
  return safe('recordScanEvidence', () => {
    const db = getDb()
    const row = db.prepare('SELECT * FROM scan_runs WHERE id = ?').get(scanRunId)
    if (!row) return null
    return normaliseScanRun(row)
  })
}

/**
 * Record a scheduled-job run as canonical evidence.
 *
 * @param {string} logId — job_run_log.id
 * @param {object} [opts]
 * @param {string} [opts.project_id] — optional, not on the log row
 * @param {string} [opts.job_title] — optional human label
 * @param {string} [opts.stdout_content] — optional raw output for the stdout_log artifact
 */
export function recordScheduledJobEvidence(logId, opts = {}) {
  if (!EVIDENCE_TOGGLES.scheduledJob) return null
  return safe('recordScheduledJobEvidence', () => {
    const db = getDb()
    const row = db.prepare('SELECT * FROM job_run_log WHERE id = ?').get(logId)
    if (!row) return null
    return normaliseScheduledJobRun(row, opts)
  })
}
