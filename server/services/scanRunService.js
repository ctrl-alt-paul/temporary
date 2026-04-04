/**
 * Scan run service — manage discovery scan runs.
 */

import { randomUUID } from 'node:crypto'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import { executeScan } from './scanExecutionService.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

export function listScanRuns(filters = {}) {
  return scanRunRepo.listAll(filters)
}

export function getScanRun(id) {
  const run = scanRunRepo.findById(id)
  if (!run) throw new NotFoundError('ScanRun', id)
  return run
}

/**
 * Create a scan run record and fire off execution asynchronously.
 * Returns the scan run immediately (status='queued').
 */
export function createAndExecuteScan(mode, depth, config, triggerType = 'manual', model = null) {
  if (!mode) throw new ValidationError('mode is required')
  if (!config) throw new ValidationError('config is required')

  const id = randomUUID()
  const now = new Date().toISOString()
  scanRunRepo.create({
    id,
    mode,
    depth: depth || 'quick',
    config_json: typeof config === 'string' ? config : JSON.stringify(config),
    status: 'queued',
    trigger_type: triggerType,
    model_used: model || null,
    created_at: now,
  })

  // Fire-and-forget
  executeScan(id).catch(err => {
    console.error(`[scanRunService] Background scan ${id} error:`, err)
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
