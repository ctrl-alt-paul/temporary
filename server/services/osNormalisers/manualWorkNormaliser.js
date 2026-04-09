/**
 * @module osNormalisers/manualWorkNormaliser
 * Normalises manual work (detected from git commits without a `[task]`,
 * `[gate]`, `[system]`, or `[manual]` prefix per manualWorkService.js) into
 * a canonical attempt + git_diff artifact.
 *
 * Caller passes a plain object representing the detected manual work entry.
 * The diff body is supplied directly so this module stays free of git
 * subprocess concerns.
 */
import { findOrCreateAttempt, findOrCreateArtifact } from './idempotency.js'

/**
 * @param {object} input
 * @param {string} input.id stable identifier for the manual work entry
 *   (typically the commit sha or `manual:{commit_sha}`)
 * @param {string} [input.project_id]
 * @param {string} [input.commit_sha]
 * @param {string} [input.commit_message]
 * @param {string} [input.author]
 * @param {string} [input.committed_at]
 * @param {string} [input.diff] git diff body — written as a `file` artifact when present
 */
export function normaliseManualWork(input) {
  if (!input?.id) throw new Error('manual work normaliser requires input.id')

  const attempt = findOrCreateAttempt('manual_work', input.id, {
    project_id: input.project_id ?? null,
    engine_type: 'manual',
    engine_name: input.author ?? 'manual',
    summary: input.commit_message ?? null,
    session_ref: input.commit_sha ?? null,
    finished_at: input.committed_at,
  }, { terminate: 'completed' })

  const artifacts = []
  if (input.diff) {
    artifacts.push(findOrCreateArtifact(attempt.id, {
      artifact_type: 'git_diff',
      storage_type: 'file',
      content: input.diff,
      mime_type: 'text/x-diff',
      metadata: {
        commit_sha: input.commit_sha ?? null,
        author: input.author ?? null,
      },
    }).artifact)
  }

  return { attempt, artifacts }
}
