/**
 * Orchestrator service — Dex's brain for department work.
 *
 * Reads playbooks, constructs prompts, manages deliverables, calculates costs.
 * Does NOT directly call the gateway — that's done by the frontend/gateway layer.
 *
 * This file is a barrel re-exporter only. Actual implementation lives in:
 *
 *   orchestrator/playbook.js              — playbook reading + assembly
 *   orchestrator/prompt.js                — buildTaskPrompt
 *   orchestrator/taskGeneration.js        — buildTaskGenerationPrompt
 *   orchestrator/getters.js               — deliverable read helpers
 *   orchestrator/deliverables.js          — createDeliverable + updateDeliverableValidation
 *   orchestrator/deliverableReview.js     — reviewDeliverable state machine
 *   orchestrator/engineeringCompletion.js — processEngineeringCompletion + approve/reject/scaffolding
 *
 * Prior extractions (R32) still live in:
 *   ../prompts/taskPromptBuilder.js — engineering/standard/CLI prompt builders
 *   ./planService.js                — task plan parsing + creation
 *   ./costCalcService.js            — cost calculation
 *
 * Known issues affecting this domain are tracked in docs/audit/open-issues.md.
 *
 * @module server/services/orchestratorService
 */

// ─── Playbook ──────────────────────────────────────────────────────────────
export { assemblePlaybook, getPlaybook, listPlaybooks, PLAYBOOKS_DIR } from './orchestrator/playbook.js'

// ─── Task prompt construction ─────────────────────────────────────────────
export { buildTaskPrompt } from './orchestrator/prompt.js'
export { buildTaskGenerationPrompt } from './orchestrator/taskGeneration.js'

// ─── Deliverables — read ───────────────────────────────────────────────────
export { getDeliverable, getTaskDeliverable, getProjectDeliverables } from './orchestrator/getters.js'

// ─── Deliverables — write ──────────────────────────────────────────────────
export { createDeliverable, updateDeliverableValidation } from './orchestrator/deliverables.js'
export { reviewDeliverable } from './orchestrator/deliverableReview.js'

// ─── Engineering completion pipeline ──────────────────────────────────────
export {
  processEngineeringCompletion,
  approveEngineeringTask,
  rejectEngineeringTaskWithRevert,
  rejectEngineeringTaskWithNotes,
  setupProjectScaffolding,
} from './orchestrator/engineeringCompletion.js'

// ─── Deprecated re-exports from prior R32 extractions ─────────────────────
// Callers should import directly from the target module. Retained for
// backward compatibility.

export { buildCliTaskPrompt } from '../prompts/taskPromptBuilder.js'

export {
  createTasksFromGeneration,
  parseProjectMeta,
  applyProjectMeta,
  parseTaskPlan,
  createTasksFromPlan,
} from './planService.js'

export {
  calculateCost,
  getModelPricing,
  getProjectCostSummary,
} from './costCalcService.js'
