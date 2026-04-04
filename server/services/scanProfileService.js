/**
 * Scan profile service — manage scan configurations.
 */

import { randomUUID } from 'node:crypto'
import * as scanProfileRepo from '../repos/scanProfileRepo.js'
import { createAndExecuteScan } from './scanRunService.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

export function listProfiles() {
  return scanProfileRepo.listAll()
}

export function getProfile(id) {
  const profile = scanProfileRepo.findById(id)
  if (!profile) throw new NotFoundError('ScanProfile', id)
  return profile
}

export function createProfile(data) {
  if (!data.name?.trim()) throw new ValidationError('name is required')
  if (!data.mode) throw new ValidationError('mode is required')
  if (!data.config_json) throw new ValidationError('config_json is required')

  const id = randomUUID()
  const now = new Date().toISOString()
  scanProfileRepo.create({
    id,
    name: data.name.trim(),
    mode: data.mode,
    depth: data.depth || 'quick',
    config_json: typeof data.config_json === 'string' ? data.config_json : JSON.stringify(data.config_json),
    schedule: data.schedule || null,
    budget_cap_usd: data.budget_cap_usd ?? 0.50,
    enabled: data.enabled ?? 1,
    created_at: now,
    updated_at: now,
  })
  return scanProfileRepo.findById(id)
}

export function updateProfile(id, data) {
  getProfile(id) // throws if missing
  const allowed = ['name', 'mode', 'depth', 'config_json', 'schedule', 'budget_cap_usd', 'enabled']
  const filtered = {}
  for (const key of allowed) {
    if (data[key] !== undefined) {
      filtered[key] = data[key]
    }
  }
  if (Object.keys(filtered).length === 0) return scanProfileRepo.findById(id)
  scanProfileRepo.updateFields(id, filtered)
  return scanProfileRepo.findById(id)
}

export function deleteProfile(id) {
  getProfile(id) // throws if missing
  scanProfileRepo.deleteById(id)
}

/**
 * Run a scan using a saved profile's configuration.
 * Creates a new scan run and fires execution asynchronously.
 */
export function runProfile(profileId) {
  const profile = getProfile(profileId)
  const config = typeof profile.config_json === 'string'
    ? profile.config_json
    : JSON.stringify(profile.config_json)

  const scanRun = createAndExecuteScan(profile.mode, profile.depth, config, 'manual')

  // Update last_run_at on profile
  scanProfileRepo.updateFields(profileId, { last_run_at: new Date().toISOString() })

  return scanRun
}
