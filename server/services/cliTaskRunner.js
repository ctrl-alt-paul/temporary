/**
 * CLI Task Runner — executes tasks via CLI engines (Claude Code, Cursor).
 * Contains `runCliEngineeringTask` and `runCliGenericTask`, extracted from taskRunnerService.
 *
 * Engineering tasks include validation loops with git-based retry.
 * Generic tasks run a single CLI invocation without git validation.
 * @module server/services/cliTaskRunner
 */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { buildCliTaskPrompt } from '../prompts/taskPromptBuilder.js'
import { calculateCost } from './costCalcService.js'
import { createDeliverable, processEngineeringCompletion } from './orchestratorService.js'
import { transitionTask, getTask, startTask } from './taskService.js'
import { resolveStageModel, getExecutionSettings } from './stageSettingsService.js'
import { getEffectiveEngine, getEffectiveModel, spawnCliEngine, writeCliSystemPrompt, writeCursorTaskRules, cleanupCliFiles, checkEngineAvailability, checkEngineAuth } from './cliEngineService.js'
import { discardChanges, getGitDiffSummary, getHeadHash, ensureCursorGitignore } from '../utils/git.js'
import { MAX_VALIDATION_ATTEMPTS } from '../config.js'
import { recordCliAttemptEvidence } from './osEvidenceWriter.js'
import { captureTaskAttemptEvidence } from './osTaskEvidenceCapture.js'

// ─── Shared Helpers (from taskRunnerService) ───────────────────────────────

/** Set status_reason on a task (visible in UI). */
function setTaskStatusReason(taskId, reason) {
  const db = getDb()
  db.prepare("UPDATE tasks SET status_reason = ?, updated_at = datetime('now') WHERE id = ?").run(reason, taskId)
}

function extractFilePaths(text) {
  const regex = /(?:docs|src|tests|scripts|public|assets|server|lib|config)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html|sql|yaml|yml|toml|env)/g
  const paths = []
  let match
  while ((match = regex.exec(text)) !== null) {
    if (!paths.includes(match[0])) paths.push(match[0])
  }
  return paths
}

function recordAttemptStart(taskId, attempt, sessionKey, model) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO task_run_attempts (id, task_id, attempt, session_key, model_used, status)
    VALUES (?, ?, ?, ?, ?, 'running')
  `).run(id, taskId, attempt, sessionKey, model)
  return id
}

function getCumulativeUsage(taskId) {
  const db = getDb()
  return db.prepare(`
    SELECT COALESCE(SUM(tokens_input), 0) as total_input,
           COALESCE(SUM(tokens_output), 0) as total_output,
           COALESCE(SUM(cost_usd), 0) as total_cost,
           COUNT(*) as attempt_count
    FROM task_run_attempts WHERE task_id = ?
  `).get(taskId)
}

async function saveRecoveryFile(projectId, taskId, content) {
  try {
    const { writeFile, mkdir } = await import('node:fs/promises')
    const { join } = await import('node:path')
    const { homedir } = await import('node:os')
    const db = getDb()
    const project = db.prepare('SELECT slug FROM projects WHERE id = ?').get(projectId)
    if (!project?.slug) return

    const recoveryDir = join(homedir(), '.openclaw', 'workspace', 'projects', project.slug, '.recovery')
    await mkdir(recoveryDir, { recursive: true })
    await writeFile(join(recoveryDir, `task-${taskId}.txt`), content, 'utf-8')
    console.log(`[TaskRunner] Recovery file saved: ${recoveryDir}/task-${taskId}.txt`)
  } catch (err) {
    console.error(`[TaskRunner] Failed to save recovery file: ${err.message}`)
  }
}

/**
 * Build a combined deliverable summary from multiple CLI attempts.
 */
function buildCombinedDeliverableSummary(taskId, engineLabel, initialResult, resumeResult, validationFeedback) {
  const db = getDb()
  const attempts = db.prepare(
    'SELECT attempt, cost_usd, tokens_output FROM task_run_attempts WHERE task_id = ? ORDER BY attempt'
  ).all(taskId)
  const totalCost = attempts.reduce((sum, a) => sum + (a.cost_usd || 0), 0)
  const totalTokens = attempts.reduce((sum, a) => sum + (a.tokens_output || 0), 0)

  const parts = []
  parts.push(`**Task complete** (${attempts.length} attempt${attempts.length > 1 ? 's' : ''}, $${totalCost.toFixed(4)}, ${totalTokens.toLocaleString()} output tokens)`)
  parts.push('')

  if (initialResult) {
    parts.push('### Initial Build')
    parts.push(initialResult)
    parts.push('')
  }

  if (validationFeedback && resumeResult) {
    parts.push('### Validation Fix')
    parts.push(`**Issue:** ${validationFeedback.slice(0, 500)}`)
    parts.push('')
    parts.push(`**Fix:** ${resumeResult}`)
    parts.push('')
  }

  parts.push(`### Result`)
  parts.push(`Final validation passed via ${engineLabel}.`)

  return parts.join('\n')
}

// ─── CLI Engineering Task ──────────────────────────────────────────────────

/**
 * CLI Engine engineering task — uses Claude Code or Cursor CLI instead of OC gateway.
 * Fresh child_process.spawn per attempt; no OC sessions involved.
 * Git checkout on retry to discard failed changes.
 *
 * @param {string} engine - 'claude-code' or 'cursor'
 * @param {string} taskId
 * @param {string} projectId
 * @param {AbortController} abortController
 * @param {function} emitProgress - SSE progress emitter
 */
export async function runCliEngineeringTask(engine, taskId, projectId, abortController, emitProgress) {
  const db = getDb()

  console.log(`[CliTask] Starting ${engine} task ${taskId} for project ${projectId}`)

  // Pre-flight checks
  const availability = await checkEngineAvailability(engine)
  console.log(`[CliTask] Engine availability: ${JSON.stringify(availability)}`)
  if (!availability.available) {
    console.log(`[CliTask] BLOCKED — engine not available: ${availability.reason}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, availability.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: availability.reason })
    return
  }

  const auth = await checkEngineAuth(engine)
  console.log(`[CliTask] Engine auth: ${JSON.stringify(auth)}`)
  if (!auth.authenticated) {
    console.log(`[CliTask] BLOCKED — engine not authenticated: ${auth.reason}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, auth.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: auth.reason })
    return
  }

  // Build prompt (no side effects — no validation_attempts increment, no session key)
  const promptData = buildCliTaskPrompt(taskId)
  const { prompt, projectPath, taskType } = promptData

  const task = getTask(taskId)
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const stageModel = resolveStageModel(projectId, task.stage, task.model_override)
  const model = getEffectiveModel(engine, task, stageModel)

  const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
  const modelLabel = model || 'default'

  console.log(`[CliTask] Engine: ${engineLabel}, Model: ${modelLabel}, Path: ${projectPath}`)

  // Ensure Cursor gitignore for task.mdc
  if (engine === 'cursor') {
    ensureCursorGitignore(projectPath)
  }

  // Get timeout from runtime_config or use default
  let runtimeConfig = {}
  try { runtimeConfig = JSON.parse(project?.runtime_config || '{}') } catch {}
  const timeout = (runtimeConfig.cli_timeout_ms) || 600_000

  // Record baseline HEAD hash before CLI runs — used to detect changes including commits
  const baselineHash = await getHeadHash(projectPath)
  console.log(`[CliTask] Baseline HEAD: ${baselineHash?.slice(0, 7) || 'none'}`)

  for (let attempt = 1; attempt <= MAX_VALIDATION_ATTEMPTS; attempt++) {
    if (abortController.signal.aborted) {
      setTaskStatusReason(taskId, 'Task cancelled by user')
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // On retry: discard failed changes to restore clean state
    if (attempt > 1) {
      emitProgress(projectId, 'task_progress', {
        taskId, message: `Discarding failed changes and retrying (${attempt}/${MAX_VALIDATION_ATTEMPTS})...`,
      })
      await discardChanges(projectPath, baselineHash)
    }

    // Write system prompt / rules file (engine-specific)
    let systemPromptFile = null
    if (engine === 'claude-code') {
      systemPromptFile = writeCliSystemPrompt(taskId, prompt)
    } else if (engine === 'cursor') {
      writeCursorTaskRules(projectPath, prompt)
    }

    // Build CLI task prompt (short trigger for Cursor, full prompt for Claude Code)
    const cliPrompt = engine === 'cursor'
      ? `Execute the engineering task as described in .cursor/rules/task.mdc. Read the rules file first, then complete all work.`
      : `Execute the task described in the system prompt. Complete all work, run tests, and verify everything works.`

    const attemptId = recordAttemptStart(taskId, attempt, `cli:${engine}:${taskId}:${attempt}`, model || engineLabel)

    emitProgress(projectId, 'task_progress', {
      taskId,
      message: attempt === 1
        ? `Running via ${engineLabel}${model ? ` [${modelLabel}]` : ''}...`
        : `Retry ${attempt}/${MAX_VALIDATION_ATTEMPTS} via ${engineLabel}...`,
    })

    // Spawn CLI engine
    const result = await spawnCliEngine(engine, {
      projectPath,
      prompt: cliPrompt,
      systemPromptFile,
      model,
      timeout,
      abortController,
      taskId,
      attempt,
      onProgress: (type, message) => {
        if (abortController._resetTimeout) abortController._resetTimeout()
        emitProgress(projectId, 'task_progress', { taskId, message })
      },
      onEvent: (event) => {
        if (abortController._resetTimeout) abortController._resetTimeout()
        if (event.type === 'assistant' && event.message?.content) {
          for (const block of event.message.content) {
            if (block.type === 'tool_use') {
              const toolName = block.name || 'tool'
              const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
              emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
            }
          }
        }
      },
    })

    console.log(`[CliTask] CLI result — error: ${result.error || 'none'}, timedOut: ${result.timedOut}, rateLimit: ${result.isRateLimit}, cost: ${result.cost}, resultLen: ${(result.result || '').length}`)

    // Clean up temp files immediately
    cleanupCliFiles(engine, taskId, projectPath)

    // Record usage
    const usage = {
      prompt_tokens: result.usage?.tokens_input || 0,
      completion_tokens: result.usage?.tokens_output || 0,
    }
    const cost = result.cost ?? calculateCost(model, usage.prompt_tokens, usage.completion_tokens)

    // Update attempt record with real data
    const dbInner = getDb()
    dbInner.prepare(`
      UPDATE task_run_attempts
      SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now')
      WHERE id = ?
    `).run(usage.prompt_tokens, usage.completion_tokens, cost, result.error ? 'failed' : 'completed', result.result || null, attemptId)

    // Store transcript summary
    if (result.transcriptSummary) {
      dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?")
        .run(result.transcriptSummary, attemptId)
    }

    // Phase 5 — additive canonical evidence + definition-driven validation.
    // Fire-and-forget: every step is guarded so a normaliser/validator fault
    // cannot fail the task.
    recordCliAttemptEvidence(attemptId, { engine, taskId, attempt })
    captureTaskAttemptEvidence(attemptId, { engine, taskId, attempt })

    // Handle abort
    if (result.error === 'Aborted') {
      setTaskStatusReason(taskId, 'Task cancelled by user')
      transitionTask(taskId, 'queued')
      emitProgress(projectId, 'task_cancelled', { taskId })
      return
    }

    // Handle rate limit
    if (result.isRateLimit) {
      transitionTask(taskId, 'queued')
      setTaskStatusReason(taskId, `Rate limit reached on ${engineLabel}`)
      emitProgress(projectId, 'task_blocked', {
        taskId,
        reason: `Rate limit reached on ${engineLabel}. Switch engine in Stage Settings or wait for reset.`,
        isRateLimit: true,
      })
      return
    }

    // Handle auth error
    if (result.error && (result.error.includes('not authenticated') || result.error.includes('Re-authenticate'))) {
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, result.error)
      emitProgress(projectId, 'task_blocked', { taskId, reason: result.error })
      return
    }

    // Handle timeout with partial work detection
    if (result.timedOut) {
      const diff = await getGitDiffSummary(projectPath, baselineHash)
      if (diff) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `Engine timed out but found partial work — validating...`,
        })
        // Fall through to validation below
      } else if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `Engine timed out with no changes — retrying...`,
        })
        continue
      } else {
        await discardChanges(projectPath)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Engine timed out ${MAX_VALIDATION_ATTEMPTS} times with no output`)
        emitProgress(projectId, 'task_blocked', { taskId, reason: `Engine timed out ${MAX_VALIDATION_ATTEMPTS} times with no output` })
        return
      }
    }

    // Handle other errors
    if (result.error && !result.timedOut) {
      if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `${engineLabel} error: ${result.error.slice(0, 100)} — retrying...`,
        })
        continue
      }
      await discardChanges(projectPath, baselineHash)
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, `${engineLabel} failed: ${result.error.slice(0, 200)}`)
      emitProgress(projectId, 'task_blocked', { taskId, reason: `${engineLabel} failed: ${result.error.slice(0, 200)}` })
      return
    }

    // Success path — check for file changes via git diff
    const diff = await getGitDiffSummary(projectPath, baselineHash)
    console.log(`[CliTask] Git diff check: ${diff ? 'changes found' : 'NO CHANGES'} — diff: ${(diff || '').slice(0, 200)}`)
    if (!diff && !result.timedOut) {
      if (attempt < MAX_VALIDATION_ATTEMPTS) {
        emitProgress(projectId, 'task_progress', {
          taskId, message: `${engineLabel} completed but no file changes detected — retrying...`,
        })
        continue
      }
      await discardChanges(projectPath, baselineHash)
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, 'CLI engine completed without creating any files')
      emitProgress(projectId, 'task_blocked', { taskId, reason: 'CLI engine completed without creating any files' })
      return
    }

    console.log(`[CliTask] Changes detected — creating deliverable...`)
    const cumulative = getCumulativeUsage(taskId)
    try {
      createDeliverable({
        task_id: taskId,
        project_id: projectId,
        department_id: 'engineering',
        content: result.result || `[${engineLabel} task completed — see git diff for changes]`,
        summary: (result.result || '').slice(0, 200) || `Completed via ${engineLabel}`,
        model_used: model || engineLabel,
        session_key: `cli:${engine}:${taskId}:${attempt}`,
        tokens_input: cumulative.total_input,
        tokens_output: cumulative.total_output,
        cost_usd: cumulative.total_cost,
      })
    } catch (err) {
      console.error(`[TaskRunner] CLI deliverable creation failed: ${err.message}`)
      await saveRecoveryFile(projectId, taskId, result.result || '')
      transitionTask(taskId, 'blocked')
      emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
      return
    }

    // Sync validation_attempts for processEngineeringCompletion
    dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt, taskId)

    // Run validation (same as OC path — git commit, test, etc.)
    console.log(`[CliTask] Running validation (attempt ${attempt})...`)
    emitProgress(projectId, 'task_validating', { taskId, attempt })

    let validationResult
    try {
      validationResult = await processEngineeringCompletion(projectId, taskId)
    } catch (err) {
      console.error(`[TaskRunner] CLI validation error: ${err.message}`)
      emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
      return
    }

    console.log(`[CliTask] Validation result: passed=${validationResult.passed}, blocked=${validationResult.blocked}`)
    if (validationResult.passed) {
      const cumFinal = getCumulativeUsage(taskId)
      emitProgress(projectId, 'task_validated', {
        taskId, commitHash: validationResult.commitResult?.hash, attempt,
        totalCost: cumFinal.total_cost, engine,
      })
      emitProgress(projectId, 'task_complete', {
        taskId, tokensInput: cumFinal.total_input, tokensOutput: cumFinal.total_output,
        costUsd: cumFinal.total_cost, attempts: attempt, engine,
      })
      return
    }

    if (validationResult.blocked || attempt >= MAX_VALIDATION_ATTEMPTS) {
      const cumFinal = getCumulativeUsage(taskId)
      const reason = `Validation failed after ${attempt} attempt(s): ${typeof validationResult.feedback === 'string' ? validationResult.feedback.slice(0, 300) : 'see validation report'}`
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, reason)
      try {
        dbInner.prepare("UPDATE task_deliverables SET validation_json = ?, status = 'rejected' WHERE task_id = ? AND archived_at IS NULL")
          .run(JSON.stringify(validationResult.validationResult), taskId)
      } catch { /* deliverable may not exist */ }
      emitProgress(projectId, 'task_blocked', {
        taskId, reason, attempt, totalCost: cumFinal.total_cost, engine,
      })
      return
    }

    // Validation failed, retries remaining — resume CLI session with feedback
    const feedback = typeof validationResult.feedback === 'string' ? validationResult.feedback : 'Validation failed — please fix the issues and try again.'
    console.log(`[CliTask] Validation failed (attempt ${attempt}) — resuming session with feedback`)

    emitProgress(projectId, 'task_validation_failed', {
      taskId, attempt, maxAttempts: MAX_VALIDATION_ATTEMPTS,
      feedback: feedback.slice(0, 200),
      engine,
    })

    // Resume the same CLI session — give it the feedback as the next prompt
    if (engine === 'claude-code' && result.sessionId) {
      const resumePrompt = `Validation failed. Fix these issues:\n\n${feedback}\n\nFix the problems and ensure all work is complete.`
      const resumeAttemptId = recordAttemptStart(taskId, attempt + 1, `cli:${engine}:${taskId}:${attempt + 1}`, model || engineLabel)

      emitProgress(projectId, 'task_progress', {
        taskId, message: `Resuming session with validation feedback (attempt ${attempt + 1})...`,
      })

      // Delete the failed deliverable to allow new one
      dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').run(taskId)
      dbInner.prepare("UPDATE tasks SET status = 'in_progress', validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt + 1, taskId)

      const resumeResult = await spawnCliEngine(engine, {
        projectPath,
        prompt: resumePrompt,
        model,
        timeout,
        abortController,
        taskId,
        attempt: attempt + 1,
        resumeSessionId: result.sessionId,
        onProgress: (type, message) => {
          emitProgress(projectId, 'task_progress', { taskId, message })
        },
        onEvent: (event) => {
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'tool_use') {
                const toolName = block.name || 'tool'
                const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
                emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
              }
            }
          }
        },
      })

      console.log(`[CliTask] Resume result — error: ${resumeResult.error || 'none'}, cost: ${resumeResult.cost}`)

      // Update attempt record
      const resumeUsage = { prompt_tokens: resumeResult.usage?.tokens_input || 0, completion_tokens: resumeResult.usage?.tokens_output || 0 }
      const resumeCost = resumeResult.cost ?? calculateCost(model, resumeUsage.prompt_tokens, resumeUsage.completion_tokens)
      dbInner.prepare("UPDATE task_run_attempts SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now') WHERE id = ?")
        .run(resumeUsage.prompt_tokens, resumeUsage.completion_tokens, resumeCost, resumeResult.error ? 'failed' : 'completed', resumeResult.result || null, resumeAttemptId)
      if (resumeResult.transcriptSummary) {
        dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?").run(resumeResult.transcriptSummary, resumeAttemptId)
      }

      // Phase 5 — canonical evidence + definition-driven validation for the resume attempt.
      recordCliAttemptEvidence(resumeAttemptId, { engine, taskId, attempt: attempt + 1 })
      captureTaskAttemptEvidence(resumeAttemptId, { engine, taskId, attempt: attempt + 1 })

      if (resumeResult.error === 'Aborted') {
        setTaskStatusReason(taskId, 'Task cancelled by user during resume')
        transitionTask(taskId, 'queued')
        emitProgress(projectId, 'task_cancelled', { taskId })
        return
      }

      if (resumeResult.error) {
        await discardChanges(projectPath, baselineHash)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Resume failed: ${resumeResult.error.slice(0, 200)}`)
        emitProgress(projectId, 'task_blocked', { taskId, reason: `Resume failed: ${resumeResult.error.slice(0, 200)}` })
        return
      }

      // Check for changes again
      const resumeDiff = await getGitDiffSummary(projectPath, baselineHash)
      if (!resumeDiff) {
        await discardChanges(projectPath, baselineHash)
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, 'No file changes after resume fix attempt')
        emitProgress(projectId, 'task_blocked', { taskId, reason: 'No file changes after resume fix attempt' })
        return
      }

      // Create new deliverable with combined summary from all attempts
      const cumResume = getCumulativeUsage(taskId)
      const combinedContent = buildCombinedDeliverableSummary(taskId, engineLabel, result.result, resumeResult.result, feedback)
      try {
        createDeliverable({
          task_id: taskId, project_id: projectId, department_id: 'engineering',
          content: combinedContent,
          summary: (combinedContent || '').slice(0, 200),
          model_used: model || engineLabel,
          session_key: `cli:${engine}:${taskId}:${attempt + 1}`,
          tokens_input: cumResume.total_input, tokens_output: cumResume.total_output,
          cost_usd: cumResume.total_cost,
        })
      } catch (err) {
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Deliverable creation failed: ${err.message}`)
        emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
        return
      }

      dbInner.prepare("UPDATE tasks SET validation_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(attempt + 1, taskId)

      console.log(`[CliTask] Running validation on resumed work (attempt ${attempt + 1})...`)
      emitProgress(projectId, 'task_validating', { taskId, attempt: attempt + 1 })

      let resumeValidation
      try {
        resumeValidation = await processEngineeringCompletion(projectId, taskId)
      } catch (err) {
        transitionTask(taskId, 'blocked')
        setTaskStatusReason(taskId, `Validation error: ${err.message}`)
        emitProgress(projectId, 'task_failed', { taskId, error: `Validation error: ${err.message}` })
        return
      }

      console.log(`[CliTask] Resume validation: passed=${resumeValidation.passed}`)
      if (resumeValidation.passed) {
        const cumFinal = getCumulativeUsage(taskId)
        emitProgress(projectId, 'task_validated', {
          taskId, commitHash: resumeValidation.commitResult?.hash, attempt: attempt + 1,
          totalCost: cumFinal.total_cost, engine,
        })
        emitProgress(projectId, 'task_complete', {
          taskId, tokensInput: cumFinal.total_input, tokensOutput: cumFinal.total_output,
          costUsd: cumFinal.total_cost, attempts: attempt + 1, engine,
        })
        return
      }

      // Resume fix also failed validation — revert everything and block
      await discardChanges(projectPath, baselineHash)
      const cumFinal = getCumulativeUsage(taskId)
      const finalReason = `Validation failed after resume fix: ${typeof resumeValidation.feedback === 'string' ? resumeValidation.feedback.slice(0, 300) : 'see validation report'}`
      transitionTask(taskId, 'blocked')
      setTaskStatusReason(taskId, finalReason)
      try {
        dbInner.prepare("UPDATE task_deliverables SET validation_json = ?, status = 'rejected' WHERE task_id = ? AND archived_at IS NULL")
          .run(JSON.stringify(resumeValidation.validationResult), taskId)
      } catch { /* deliverable may not exist */ }
      emitProgress(projectId, 'task_blocked', {
        taskId, reason: finalReason, attempt: attempt + 1, totalCost: cumFinal.total_cost, engine,
      })
      return
    }

    // Non-Claude-Code engine or no session ID — fall back to discard + retry
    dbInner.prepare('DELETE FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL').run(taskId)
    dbInner.prepare("UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(taskId)
  }
}

// ─── CLI Generic Task ──────────────────────────────────────────────────────

/**
 * CLI Generic Task — runs non-engineering tasks (spec, design, QA, ops) via CLI engine.
 * Simpler than runCliEngineeringTask: no git validation loop, no resume.
 *
 * @param {string} engine - 'claude-code' or 'cursor'
 * @param {string} taskId
 * @param {string} projectId
 * @param {AbortController} abortController
 * @param {function} emitProgress - SSE progress emitter
 */
export async function runCliGenericTask(engine, taskId, projectId, abortController, emitProgress) {
  const db = getDb()

  console.log(`[CliGenericTask] Starting ${engine} generic task ${taskId} for project ${projectId}`)

  // Pre-flight checks
  const availability = await checkEngineAvailability(engine)
  if (!availability.available) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, availability.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: availability.reason })
    return
  }

  const auth = await checkEngineAuth(engine)
  if (!auth.authenticated) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, auth.reason)
    emitProgress(projectId, 'task_blocked', { taskId, reason: auth.reason })
    return
  }

  // Build prompt (handles all departments now)
  const promptData = buildCliTaskPrompt(taskId)
  const { prompt, projectPath } = promptData

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  const task = getTask(taskId)
  const stageModel = resolveStageModel(projectId, task.stage, task.model_override)
  const model = getEffectiveModel(engine, task, stageModel)

  const engineLabel = engine === 'claude-code' ? 'Claude Code' : 'Cursor'
  const modelLabel = model || 'default'

  console.log(`[CliGenericTask] Engine: ${engineLabel}, Model: ${modelLabel}, Dept: ${task.department_id}, Stage: ${task.stage}`)

  // Ensure Cursor gitignore
  if (engine === 'cursor' && projectPath) {
    ensureCursorGitignore(projectPath)
  }

  const timeout = 600_000  // 10 min default for non-engineering

  // Write system prompt / rules
  let systemPromptFile = null
  if (engine === 'claude-code') {
    systemPromptFile = writeCliSystemPrompt(taskId, prompt)
  } else if (engine === 'cursor' && projectPath) {
    writeCursorTaskRules(projectPath, prompt)
  }

  const cliPrompt = engine === 'cursor'
    ? 'Execute the task as described in .cursor/rules/task.mdc. Read the rules file first, then complete all work.'
    : 'Execute the task described in the system prompt. Complete all work and write deliverables to disk.'

  const attemptId = recordAttemptStart(taskId, 1, `cli:${engine}:${taskId}:1`, model || engineLabel)

  emitProgress(projectId, 'task_progress', {
    taskId,
    message: `Running via ${engineLabel}${model ? ` [${modelLabel}]` : ''}...`,
  })

  // Spawn CLI engine
  const result = await spawnCliEngine(engine, {
    projectPath,
    prompt: cliPrompt,
    systemPromptFile,
    model,
    timeout,
    abortController,
    taskId,
    attempt: 1,
    onProgress: (type, message) => {
      if (abortController._resetTimeout) abortController._resetTimeout()
      emitProgress(projectId, 'task_progress', { taskId, message })
    },
    onEvent: (event) => {
      if (abortController._resetTimeout) abortController._resetTimeout()
      if (event.type === 'assistant' && event.message?.content) {
        for (const block of event.message.content) {
          if (block.type === 'tool_use') {
            const toolName = block.name || 'tool'
            const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
            emitProgress(projectId, 'task_progress', { taskId, message: `🔧 ${toolName}: ${String(input).slice(0, 80)}` })
          }
        }
      }
    },
  })

  console.log(`[CliGenericTask] CLI result — error: ${result.error || 'none'}, cost: ${result.cost}`)

  // Clean up temp files
  if (projectPath) cleanupCliFiles(engine, taskId, projectPath)

  // Record usage
  const usage = {
    prompt_tokens: result.usage?.tokens_input || 0,
    completion_tokens: result.usage?.tokens_output || 0,
  }
  const cost = result.cost ?? calculateCost(model, usage.prompt_tokens, usage.completion_tokens)

  const dbInner = getDb()
  dbInner.prepare(`
    UPDATE task_run_attempts
    SET tokens_input = ?, tokens_output = ?, cost_usd = ?, status = ?, result_text = ?, completed_at = datetime('now')
    WHERE id = ?
  `).run(usage.prompt_tokens, usage.completion_tokens, cost, result.error ? 'failed' : 'completed', result.result || null, attemptId)

  if (result.transcriptSummary) {
    dbInner.prepare("UPDATE task_run_attempts SET transcript_summary = ? WHERE id = ?")
      .run(result.transcriptSummary, attemptId)
  }

  // Phase 5 — canonical evidence + definition-driven validation for the single-shot CLI path.
  recordCliAttemptEvidence(attemptId, { engine, taskId, attempt: 1 })
  captureTaskAttemptEvidence(attemptId, { engine, taskId, attempt: 1 })

  // Handle errors
  if (result.error === 'Aborted') {
    setTaskStatusReason(taskId, 'Task cancelled by user')
    transitionTask(taskId, 'queued')
    emitProgress(projectId, 'task_cancelled', { taskId })
    return
  }

  if (result.isRateLimit) {
    setTaskStatusReason(taskId, `Rate limit reached on ${engineLabel}`)
    transitionTask(taskId, 'queued')
    emitProgress(projectId, 'task_blocked', { taskId, reason: `Rate limit on ${engineLabel}`, isRateLimit: true })
    return
  }

  if (result.error) {
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, `${engineLabel} failed: ${result.error.slice(0, 200)}`)
    emitProgress(projectId, 'task_blocked', { taskId, reason: `${engineLabel} failed: ${result.error.slice(0, 200)}` })
    return
  }

  // Success — create deliverable from CLI result
  const cumulative = getCumulativeUsage(taskId)
  try {
    createDeliverable({
      task_id: taskId,
      project_id: projectId,
      department_id: task.department_id || undefined,
      content: result.result || `[${engineLabel} task completed]`,
      summary: (result.result || '').slice(0, 200) || `Completed via ${engineLabel}`,
      model_used: model || engineLabel,
      session_key: `cli:${engine}:${taskId}:1`,
      tokens_input: cumulative.total_input,
      tokens_output: cumulative.total_output,
      cost_usd: cumulative.total_cost,
    })

    emitProgress(projectId, 'task_complete', {
      taskId, tokensInput: cumulative.total_input, tokensOutput: cumulative.total_output,
      costUsd: cumulative.total_cost, attempts: 1, engine,
    })
  } catch (err) {
    console.error(`[CliGenericTask] Deliverable creation failed: ${err.message}`)
    transitionTask(taskId, 'blocked')
    setTaskStatusReason(taskId, `Deliverable capture failed: ${err.message}`)
    emitProgress(projectId, 'task_failed', { taskId, error: `Deliverable capture failed: ${err.message}` })
  }
}
