/**
 * Scan run service — manage discovery scan runs (stub for Phase 2).
 */

import { randomUUID } from 'node:crypto'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

export function listScanRuns(filters = {}) {
  return scanRunRepo.listAll(filters)
}

export function getScanRun(id) {
  const run = scanRunRepo.findById(id)
  if (!run) throw new NotFoundError('ScanRun', id)
  return run
}

export function createScanRun(data) {
  if (!data.mode) throw new ValidationError('mode is required')
  if (!data.config_json) throw new ValidationError('config_json is required')

  const id = randomUUID()
  const now = new Date().toISOString()
  scanRunRepo.create({
    id,
    mode: data.mode,
    depth: data.depth || 'quick',
    config_json: typeof data.config_json === 'string' ? data.config_json : JSON.stringify(data.config_json),
    status: 'queued',
    trigger_type: data.trigger_type || 'manual',
    created_at: now,
  })
  return scanRunRepo.findById(id)
}

export function cancelScanRun(id) {
  const run = getScanRun(id)
  if (!['queued', 'running'].includes(run.status)) {
    throw new ValidationError(`Cannot cancel scan run with status: ${run.status}`)
  }
  scanRunRepo.updateStatus(id, 'cancelled')
  return scanRunRepo.findById(id)
}
