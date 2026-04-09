/**
 * @module osNormalisers
 * Barrel export for all engine + source normalisers. Each module produces
 * canonical os_attempts + os_artifacts from a legacy DTO. All normalisers
 * are idempotent — re-running on the same input produces no duplicates.
 *
 * Phase 3 Task 02 of the Validation/Playbooks/Prompts OS.
 */
export { normaliseOpenClawAttempt } from './openclawNormaliser.js'
export { normaliseClaudeCliAttempt } from './claudeCliNormaliser.js'
export { normaliseCursorAttempt, CURSOR_KNOWN_GAPS } from './cursorNormaliser.js'
export {
  normaliseScanRun,
  normaliseValidationReport,
  normaliseProposal,
} from './scanNormaliser.js'
export { normaliseProjectChatSession } from './projectChatNormaliser.js'
export { normaliseScheduledJobRun } from './scheduledJobNormaliser.js'
export { normaliseManualWork } from './manualWorkNormaliser.js'
export { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'
