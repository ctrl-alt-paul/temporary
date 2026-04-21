// Autonomy mode — reads projects.dex_autonomy_mode. Defaults to 'manual' for
// unknown / missing projects so callers never get undefined.

import * as projectRepo from '../../repos/projectRepo.js'

const VALID_MODES = ['manual', 'supervised', 'autonomous', 'continuous']

/**
 * @param {Object} args
 * @param {string} args.projectId
 * @returns {'manual'|'supervised'|'autonomous'|'continuous'}
 */
export function resolveAutonomyMode({ projectId }) {
  const project = projectRepo.findById(projectId)
  const mode = project?.dex_autonomy_mode
  return VALID_MODES.includes(mode) ? mode : 'manual'
}
