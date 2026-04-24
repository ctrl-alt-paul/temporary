/**
 * @module dex/toolRegistry
 * Aggregates per-capability-group tool definitions into a single registry.
 * New capability groups are added here as they're built.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2, docs/dex/08c-ledger-wrapper.md §11
 */
import { TASK_TOOLS } from './task.js'
import { SUBAGENT_TOOLS } from './subagent.js'
import { BULK_TOOLS } from './bulk.js'
import { BRIEF_TOOLS } from './brief.js'
import { MEMORY_TOOLS } from './memory.js'
import { SCHEDULING_TOOLS } from './scheduling.js'
import { PROJECT_TOOLS } from './project.js'
import { PIPELINE_TOOLS } from './pipeline.js'
import { GATE_TOOLS } from './gate.js'
import { PROPOSAL_TOOLS } from './proposal.js'
import { DELIVERABLE_TOOLS } from './deliverable.js'
import { SCAN_TOOLS } from './scan.js'
import { IDEA_TOOLS } from './idea.js'
import { OS_TOOLS } from './os.js'
import { SUPPLEMENTAL_TOOLS } from './supplemental.js'
import { MONITOR_TOOLS } from './monitor.js'
import { COMPOSITE_TOOLS } from './composite.js'
import { NOTIFICATION_TOOLS } from './notifications.js'
import { PLAN_TOOLS } from './plan.js'
import { REVIEW_TOOLS } from './review.js'
import { SMOKE_TOOLS } from './smoke.js'
import { PUBLISHING_TOOLS } from './publishing.js'

/**
 * @typedef {Object} CompensatingAction
 * @property {'invoke_tool'|'git_revert'|'os_file_write'|'composite'|'none'} type
 * @property {string} [tool]
 * @property {object} [input]
 * @property {string} [reason]
 * @property {Array<CompensatingAction>} [steps]
 */

/**
 * @typedef {Object} Tool
 * @property {string} name
 * @property {string} capability_group
 * @property {boolean} danger_zone
 * @property {Array<'supervised'|'autonomous'|'continuous'>} requires_approval_in
 * @property {'info'|'warn'|'danger'} severity
 * @property {string} description
 * @property {(input: unknown) => { ok: boolean, errors: string[] }} validateInput
 * @property {(input: object) => any} captureBefore
 * @property {(input: object, ctx: object) => Promise<any>} dispatch
 * @property {(output: any, input: object) => any} captureAfter
 * @property {(input: object, output: any, before: any) => CompensatingAction} compensating_action
 */

/** @type {Tool[]} */
export const TOOLS_REGISTRY = [
  ...TASK_TOOLS,
  ...SUBAGENT_TOOLS,
  ...BULK_TOOLS,
  ...BRIEF_TOOLS,
  ...MEMORY_TOOLS,
  ...SCHEDULING_TOOLS,
  ...PROJECT_TOOLS,
  ...PIPELINE_TOOLS,
  ...GATE_TOOLS,
  ...PROPOSAL_TOOLS,
  ...DELIVERABLE_TOOLS,
  ...SCAN_TOOLS,
  ...IDEA_TOOLS,
  ...OS_TOOLS,
  ...SUPPLEMENTAL_TOOLS,
  ...MONITOR_TOOLS,
  ...COMPOSITE_TOOLS,
  ...NOTIFICATION_TOOLS,
  ...PLAN_TOOLS,
  ...REVIEW_TOOLS,
  ...SMOKE_TOOLS,
  ...PUBLISHING_TOOLS,
]

/** Lookup map for O(1) access by name. */
const TOOLS_BY_NAME = new Map(TOOLS_REGISTRY.map(t => [t.name, t]))

/** @returns {Tool | null} */
export function findTool(name) {
  return TOOLS_BY_NAME.get(name) || null
}

/** For debugging / introspection — all tool names. */
export function listToolNames() {
  return TOOLS_REGISTRY.map(t => t.name)
}
