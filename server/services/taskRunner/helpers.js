/**
 * Task runner shared helpers — constants + utilities used by every task
 * execution path (standard, engineering, QA) and by captureDeliverable.
 *
 * Extracted from taskRunnerService.js as part of M1 refactor (2026-04-20).
 * @module server/services/taskRunner/helpers
 */
import { getDb } from '../../db/sqlite.js'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as taskRepo from '../../repos/taskRepo.js'
import * as attemptRepo from '../../repos/attemptRepo.js'
import * as projectRepo from '../../repos/projectRepo.js'
import { sendAndStream } from '../gatewayHttpClient.js'
import { getChatHistory } from '../gatewayWsUtil.js'
import { createDeliverable } from '../orchestratorService.js'
import { transitionTask, getTask } from '../taskService.js'
import { captureTaskAttemptEvidence } from '../osTaskEvidenceCapture.js'
import { emitProgress } from './sseProgress.js'

// ─── Constants ──────────────────────────────────────────────────────────────

export const TASK_COMPLETE_MARKER = '<!--TASK_COMPLETE-->'
export const STALL_CHECK_INTERVAL_MS = 2 * 60 * 1000
export const STALL_THRESHOLD_MS = 25 * 60 * 1000
export const MAX_NUDGES = 2
// Fallback used only when a project has execution timeout disabled — keeps runaway sessions bounded.
export const DEFAULT_HARD_TIMEOUT_MS = 30 * 60 * 1000
export const INTER_TASK_DELAY_MS = 1000
export const STAGE_EMOJIS = { spec: '📐', design: '🎨', build: '🔨', test: '🧪', launch: '🚀', maintain: '🔧', grow: '📈' }

export const NUDGE_PROMPT = 'Your previous response did not complete. Please continue and finish the task. Remember: write your deliverable to disk, then respond with a short summary ending with <!--TASK_COMPLETE--> on its own line.'

// ─── File Path Extraction ───────────────────────────────────────────────────

/**
 * Extract file paths mentioned in a deliverable text. When a `projectPath`
 * is supplied, results are filtered to paths that actually resolve to an
 * existing file under that project directory — so the manifest reflects
 * files that exist, not every path the model happened to name.
 *
 * The model frequently mentions files it *read* or *plans to touch*; those
 * should not appear in the file manifest. Disk existence is a crude proxy
 * for "was actually created", but it's correct more often than not.
 */
export function extractFilePaths(text, projectPath = null) {
  const regex = /(?:docs|src|tests|scripts|public|assets|server|lib|config)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html|sql|yaml|yml|toml|env)/g
  const paths = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (!paths.includes(match[0])) paths.push(match[0])
  }

  if (!projectPath) return paths
  const resolvedRoot = projectPath.replace(/^~/, homedir())
  return paths.filter(p => {
    try {
      return existsSync(join(resolvedRoot, p))
    } catch {
      return false
    }
  })
}

// ─── Attempt Tracking ───────────────────────────────────────────────────────

/**
 * Post-deliverable evidence capture for OC-gateway attempts. Delegates
 * to the shared osTaskEvidenceCapture helper so the CLI runner can
 * reuse the same logic.
 */
export function captureAttemptEvidencePostDeliverable(attemptId, _taskId) {
  captureTaskAttemptEvidence(attemptId, { engine: 'openclaw' })
}

/** Update a deliverable's validation_json column post-hoc. Used by the
 *  engineering path where validation runs after createDeliverable. */
export function updateDeliverableValidationJson(taskId, validationResult) {
  if (!validationResult) return
  try {
    getDb().prepare(
      "UPDATE task_deliverables SET validation_json = ? WHERE task_id = ? AND archived_at IS NULL"
    ).run(JSON.stringify(validationResult), taskId)
  } catch (err) {
    console.warn(`[TaskRunner] deliverable validation_json update failed: ${err?.message || err}`)
  }
}

export function getCumulativeUsage(taskId) {
  return attemptRepo.getCumulativeUsage(taskId)
}

// ─── Stall Detection ────────────────────────────────────────────────────────

/**
 * Send a prompt to the OC gateway with nudge retries if the agent stops
 * without producing the TASK_COMPLETE marker. Used by every OC-gateway
 * task execution path (standard / engineering / QA).
 */
export async function sendWithStallDetection(sessionKey, prompt, model, abortController, timeoutMs = DEFAULT_HARD_TIMEOUT_MS, onActivity = null) {
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let nudgeCount = 0

  const timeoutHandle = timeoutMs && timeoutMs > 0
    ? setTimeout(() => {
        if (!abortController.signal.aborted) {
          console.log(`[TaskRunner] Task timed out after ${timeoutMs / 60000} minutes`)
          abortController.abort()
        }
      }, timeoutMs)
    : null

  try {
    const result = await sendAndStream(sessionKey, prompt, {
      model,
      signal: abortController.signal,
      onDelta: onActivity ? () => onActivity() : undefined,
    })

    totalUsage.prompt_tokens += result.usage.prompt_tokens
    totalUsage.completion_tokens += result.usage.completion_tokens

    if (result.error) return { text: result.text, usage: totalUsage, error: result.error }

    if (result.text.includes(TASK_COMPLETE_MARKER)) {
      return { text: result.text, usage: totalUsage, error: null }
    }

    const historyText = await checkHistoryForCompletion(sessionKey)
    if (historyText) {
      return { text: historyText, usage: totalUsage, error: null }
    }

    while (nudgeCount < MAX_NUDGES && !abortController.signal.aborted) {
      nudgeCount++
      console.log(`[TaskRunner] No TASK_COMPLETE after stream end — nudging (${nudgeCount}/${MAX_NUDGES})`)

      const nudgeResult = await sendAndStream(sessionKey, NUDGE_PROMPT, {
        model,
        signal: abortController.signal,
        onDelta: onActivity ? () => onActivity() : undefined,
      })

      totalUsage.prompt_tokens += nudgeResult.usage.prompt_tokens
      totalUsage.completion_tokens += nudgeResult.usage.completion_tokens

      if (nudgeResult.error) return { text: nudgeResult.text, usage: totalUsage, error: nudgeResult.error }

      if (nudgeResult.text.includes(TASK_COMPLETE_MARKER)) {
        return { text: nudgeResult.text, usage: totalUsage, error: null }
      }

      const historyAfterNudge = await checkHistoryForCompletion(sessionKey)
      if (historyAfterNudge) {
        return { text: historyAfterNudge, usage: totalUsage, error: null }
      }
    }

    return { text: result.text, usage: totalUsage, error: null }
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
  }
}

/**
 * Look back through the OC gateway chat history for a TASK_COMPLETE marker
 * the stream parser may have missed. Returns the clean text up to (but not
 * including) the marker, or null if none found.
 */
export async function checkHistoryForCompletion(sessionKey) {
  try {
    const history = await getChatHistory(sessionKey, 200)
    const messages = history?.messages || history || []
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i]
      if (msg.role !== 'assistant') continue
      const blocks = Array.isArray(msg.content) ? msg.content : []
      const fullText = blocks
        .filter(b => b?.type === 'text' && typeof b.text === 'string')
        .map(b => b.text)
        .join('\n')
      if (fullText.includes(TASK_COMPLETE_MARKER)) {
        return fullText.replace(TASK_COMPLETE_MARKER, '').trim()
      }
    }
  } catch (err) {
    console.warn(`[TaskRunner] History check failed: ${err.message}`)
  }
  return null
}

// ─── Recovery ──────────────────────────────────────────────────────────────

/**
 * When deliverable capture fails (usually a DB error or validation block),
 * save the raw agent response to a recovery file so no work is lost.
 */
export async function saveRecoveryFile(projectId, taskId, content) {
  try {
    const { writeFile, mkdir } = await import('node:fs/promises')
    const project = projectRepo.findById(projectId)
    if (!project?.slug) return

    const recoveryDir = join(homedir(), '.openclaw', 'workspace', 'projects', project.slug, '.recovery')
    await mkdir(recoveryDir, { recursive: true })
    await writeFile(join(recoveryDir, `task-${taskId}.txt`), content, 'utf-8')
    console.log(`[TaskRunner] Recovery file saved: ${recoveryDir}/task-${taskId}.txt`)
  } catch (err) {
    console.error(`[TaskRunner] Failed to save recovery file: ${err.message}`)
  }
}

// ─── Deliverable Capture ────────────────────────────────────────────────────

/**
 * Capture an agent's final response as a deliverable. Used by the standard
 * and QA task paths (engineering has its own capture inline). Emits
 * `task_complete` on success, or `task_failed` + blocks the task on failure.
 */
export async function captureDeliverable(taskId, projectId, text, sessionKey, model, validation = null) {
  const cleanResponse = text.replace(TASK_COMPLETE_MARKER, '').trim()
  const cumulative = getCumulativeUsage(taskId)
  const projectPath = projectRepo.findPathById(projectId)
  const filePaths = extractFilePaths(cleanResponse, projectPath)
  const task = getTask(taskId)

  try {
    createDeliverable({
      task_id: taskId, project_id: projectId,
      department_id: task?.department_id || undefined,
      content: cleanResponse,
      summary: cleanResponse.slice(0, 200),
      model_used: model, session_key: sessionKey,
      tokens_input: cumulative.total_input,
      tokens_output: cumulative.total_output,
      cost_usd: cumulative.total_cost,
      files_json: filePaths.length > 0 ? JSON.stringify(filePaths.map(p => ({ path: p, status: 'created' }))) : undefined,
      validation_json: validation ? JSON.stringify(validation) : undefined,
    })

    emitProgress(projectId, 'task_complete', {
      taskId, tokensInput: cumulative.total_input, tokensOutput: cumulative.total_output,
      costUsd: cumulative.total_cost, attempts: cumulative.attempt_count,
    })
  } catch (err) {
    console.error(`[TaskRunner] Deliverable creation failed: ${err.message}`)
    await saveRecoveryFile(projectId, taskId, cleanResponse)
    transitionTask(taskId, 'blocked')
    emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
  }
}
