/**
 * @module promptLoader
 * Shared helper for loading a managed prompt by `os_definitions.key`.
 * Returns the current published version's content_body, or the provided
 * fallback if the definition or its version is missing. Swallows errors
 * (e.g. the table doesn't exist yet during early-startup paths) by
 * returning the fallback — matches the tolerant semantics the four
 * per-service copies of this helper have always used.
 *
 * Callers: osVerificationService, osWorkflowChangeService, osCliReviewService,
 * osAiReviewService, reviewProjectService (phase-e slice 05).
 *
 * Spec: docs/dex/phase-e/slice-05-review-project.md §5b.
 */
import * as defRepo from '../repos/osDefinitionRepo.js'

/**
 * @param {string} key                Prompt key in os_definitions
 * @param {string} [fallback='']      Returned when the key is missing or errors
 * @returns {string}
 */
export function loadPrompt(key, fallback = '') {
  try {
    const def = defRepo.findByKey(key)
    if (!def?.current_version_id) return fallback
    const v = defRepo.findVersionById(def.current_version_id)
    return v?.content_body || fallback
  } catch {
    return fallback
  }
}
