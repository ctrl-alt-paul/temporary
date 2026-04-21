// Wireframe handling — design-stage only. `wireframe_mode` governs whether
// Dex runs the wireframe task automatically, skips it, or queues for CEO.

import { getStageSetting } from './read.js'

/**
 * Current wireframe mode for a project: 'off' | 'manual' | 'auto'.
 * Reads the design-stage setting regardless of current project stage.
 * @param {Object} args
 * @param {string} args.projectId
 * @returns {'off'|'manual'|'auto'}
 */
export function resolveWireframeMode({ projectId }) {
  const setting = getStageSetting(projectId, 'design')
  return setting.wireframe_mode || 'manual'
}

/**
 * Heuristic: is this task a wireframe task? True when task_type='wireframe' OR
 * it's on the design stage with 'wireframe' in the title.
 * @param {Object} task
 * @returns {boolean}
 */
export function isWireframeTask(task) {
  if (task?.task_type === 'wireframe') return true
  if (task?.stage === 'design' && task.title && task.title.toLowerCase().includes('wireframe')) return true
  return false
}
