/**
 * Job Run Log Service — CRUD for the job_run_log table.
 * @module server/services/jobRunLogService
 */

import crypto from 'node:crypto'
import { getDb } from '../db/sqlite.js'
import { recordScheduledJobEvidence } from './osEvidenceWriter.js'

export function create({ job_id, status, started_at, model_used }) {
  const db = getDb()
  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO job_run_log (id, job_id, status, started_at, model_used)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, job_id, status, started_at || new Date().toISOString(), model_used || null)
  return db.prepare('SELECT * FROM job_run_log WHERE id = ?').get(id)
}

export function complete(logId, { status, actual_cost_usd, result_summary, error, output_json }) {
  const db = getDb()
  const completedAt = new Date().toISOString()
  const log = db.prepare('SELECT * FROM job_run_log WHERE id = ?').get(logId)
  const durationSec = log ? Math.round((new Date(completedAt) - new Date(log.started_at)) / 1000) : null
  const outputStr = output_json ? (typeof output_json === 'string' ? output_json : JSON.stringify(output_json)) : null

  db.prepare(
    `UPDATE job_run_log
     SET status = ?, completed_at = ?, duration_sec = ?,
         actual_cost_usd = ?, result_summary = ?, error = ?, output_json = ?
     WHERE id = ?`
  ).run(status, completedAt, durationSec, actual_cost_usd || 0, result_summary || null, error || null, outputStr, logId)

  // Phase 5 — canonical evidence for the scheduled job run. Fire-and-forget.
  recordScheduledJobEvidence(logId)

  return db.prepare('SELECT * FROM job_run_log WHERE id = ?').get(logId)
}

export function getByJobId(jobId, limit = 50) {
  const db = getDb()
  return db.prepare(
    'SELECT * FROM job_run_log WHERE job_id = ? ORDER BY started_at DESC LIMIT ?'
  ).all(jobId, limit)
}

export function getRecent(jobId, count = 3) {
  return getByJobId(jobId, count)
}
