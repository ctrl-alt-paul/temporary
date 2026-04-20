// Job execution + dispatch + completion notification.
// executeJob() is the single entry point called by tick (scheduled runs) and
// by lifecycle.runJobNow (manual kickoff). It drives the run_log lifecycle,
// markRunning / markCompleted / markFailed, and the retry loop.

import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as workQueueService from '../workQueueService.js'
import * as jobRunLogService from '../jobRunLogService.js'
import * as taskRunner from '../taskRunnerService.js'
import { createAndExecuteScan } from '../scanRunService.js'
import * as gatewayHttpClient from '../gatewayHttpClient.js'
import { setSessionLabel } from '../gatewayWsUtil.js'
import { ensureMemoryFile } from '../jobMemoryService.js'
import { calculateCost } from '../costCalcService.js'
import { emitNotification } from '../../utils/notifications.js'
import { extractFinalOutput } from '../../utils/extractFinalOutput.js'
import { getDb } from '../../db/sqlite.js'
import { dispatchSystem } from './systemJobs.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
// Prompt template file lives alongside the old schedulerService — keep the same path.
const MEMORY_PROMPT_TEMPLATE = readFileSync(
  join(__dirname, '..', '..', 'prompts', 'scheduled-job-memory.md'),
  'utf-8',
)

const RETRY_BACKOFFS = [60_000, 300_000, 900_000] // 60s, 5m, 15m

/**
 * §02 §4.6 — map a work_queue row to a runTask runCtx.
 * Dex- or sub-agent-created jobs run orchestrated; anything else (CEO or
 * legacy unset) runs manual to preserve CEO intent.
 */
function deriveRunCtxFromJob(job) {
  const createdBy = job?.created_by || 'ceo'
  if (createdBy === 'dex' || createdBy.startsWith('sub-agent:')) {
    return { mode: 'orchestrated', caller: 'scheduler' }
  }
  return { mode: 'manual', caller: 'scheduler' }
}

/**
 * Run one job. Handles: run_log create/complete, markRunning/markCompleted/
 * markFailed, retry with backoff on failure, and the concern-#002 hygiene
 * sync for stale failed work_queue rows on the same task.
 */
export async function executeJob(job) {
  const logEntry = jobRunLogService.create({
    job_id: job.id,
    status: 'running',
    started_at: new Date().toISOString(),
    model_used: job.model_override || null,
  })

  workQueueService.markRunning(job.id)

  try {
    const result = await dispatch(job)

    jobRunLogService.complete(logEntry.id, {
      status: 'completed',
      actual_cost_usd: result?.cost_usd || 0,
      result_summary: result?.summary || 'Completed successfully',
      output_json: result?.output_json || null,
    })

    if (job.schedule_type === 'recurring') {
      workQueueService.scheduleNextRun(job.id)
    } else {
      workQueueService.markCompleted(job.id, result)
    }

    // Concern #002 hygiene: a prior attempt on the same task may have left
    // an older work_queue row stuck at status='failed'. checkPlanGate no
    // longer reads wq_status for task-linked predecessors, but keeping the
    // data honest makes dashboards/logs readable and avoids future drift.
    if (job.type === 'task' && job.task_id) {
      workQueueService.syncFailedRowsForTask(job.task_id, job.id)
    }

    sendCompletionNotification(job, result)
  } catch (err) {
    console.error(`[Scheduler] Job "${job.title}" failed:`, err.message)

    const retryCount = (job.retry_count || 0) + 1
    const maxRetries = job.max_retries ?? 3

    if (retryCount < maxRetries) {
      workQueueService.incrementRetry(job.id)
      const backoffMs = RETRY_BACKOFFS[Math.min(retryCount - 1, RETRY_BACKOFFS.length - 1)]
      const nextRetry = new Date(Date.now() + backoffMs).toISOString()

      jobRunLogService.complete(logEntry.id, {
        status: 'retrying',
        error: err.message,
      })

      getDb().prepare(
        "UPDATE work_queue SET status = 'queued', next_run_at = ?, updated_at = datetime('now') WHERE id = ?",
      ).run(nextRetry, job.id)

      console.log(`[Scheduler] Job "${job.title}" retry ${retryCount}/${maxRetries} at ${nextRetry}`)
    } else {
      jobRunLogService.complete(logEntry.id, {
        status: 'failed',
        error: err.message,
      })
      workQueueService.markFailed(job.id, err.message)
      sendCompletionNotification(job, { error: err.message })
    }
  }
}

/** Map a work_queue row's type to the right runner. */
async function dispatch(job) {
  // §02 §4.6 — derive execution mode from who created the job:
  //   created_by='dex' or any sub-agent → orchestrated (Dex judgment active)
  //   created_by='ceo' or missing       → manual (CEO intent preserved)
  const runCtx = deriveRunCtxFromJob(job)

  switch (job.type) {
    case 'task':
      await taskRunner.runTask(job.task_id, { model: job.model_override, ...runCtx })
      return { summary: `Task ${job.task_id} completed` }

    case 'pipeline': {
      const pConfig = job.config_json
        ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json)
        : {}
      await taskRunner.runPipeline(job.project_id, pConfig.fromStage || 'build', {
        model: job.model_override,
        ...runCtx,
      })
      return { summary: `Pipeline for project ${job.project_id} completed` }
    }

    case 'scan': {
      const config = job.config_json || '{}'
      const parsed = typeof config === 'string' ? JSON.parse(config) : config
      createAndExecuteScan(
        parsed.mode || 'open',
        parsed.depth || 'quick',
        typeof config === 'string' ? config : JSON.stringify(config),
        'scheduled',
        job.model_override,
      )
      return { summary: `Scan completed (${parsed.mode}/${parsed.depth})` }
    }

    case 'generate_tasks': {
      const config = job.config_json
        ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json)
        : {}
      const prompt = config.prompt || `Generate tasks for project ${job.project_id}`
      const result = await gatewayHttpClient.chatCompletion('system:scheduled', [
        { role: 'user', content: prompt },
      ], { model: job.model_override })
      const genModel = job.model_override || 'openclaw/main'
      const genCost = calculateCost(genModel, result.usage?.prompt_tokens || 0, result.usage?.completion_tokens || 0)
      return { summary: result.text?.substring(0, 200) || 'Task generation completed', cost_usd: genCost }
    }

    case 'general': {
      const config = job.config_json
        ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json)
        : {}
      // Prompt priority: config_json.prompt (advanced override) → description
      // (the primary prompt field, required at creation) → title (last resort).
      // Most jobs should just set description. config.prompt exists for
      // programmatic callers that need to override without changing the job row.
      let prompt = config.prompt || job.description || job.title

      // Inject persistent memory for general jobs
      const memoryPath = ensureMemoryFile(job.id)
      prompt = `${MEMORY_PROMPT_TEMPLATE}\n\nMemory file path: ${memoryPath}\n\n---\n\n${prompt}`

      // Use same session key format as task runner so the Chat/Sessions page recognises it
      const runId = crypto.randomUUID().slice(0, 8)
      const sessionKey = config.sessionKey || `agent:main:scheduled:job-${job.id.slice(0, 8)}:run-${runId}`
      try {
        await setSessionLabel(sessionKey, `📅 ${job.title}`)
      } catch { /* label is nice-to-have */ }
      const result = await gatewayHttpClient.sendAndStream(sessionKey, prompt, { model: job.model_override })
      if (result.error) throw new Error(result.error)
      const model = job.model_override || 'openclaw/main'
      const cost = calculateCost(model, result.usage?.prompt_tokens || 0, result.usage?.completion_tokens || 0)
      // Extract final deliverable content, stripping conversational/process text
      const { output: finalOutput } = extractFinalOutput(result.text || '')
      const cleanSummary = finalOutput || 'Completed'
      getDb().prepare("UPDATE work_queue SET notify_summary = ? WHERE id = ?")
        .run(cleanSummary.substring(0, 500), job.id)
      return {
        summary: cleanSummary.substring(0, 200),
        sessionKey,
        cost_usd: cost,
        output_json: {
          sessionKey,
          usage: result.usage,
          model,
          final_output: finalOutput || '',
          marker_found: Boolean(finalOutput),
        },
      }
    }

    case 'system':
      return await dispatchSystem(job)

    default:
      throw new Error(`Unknown job type: ${job.type}`)
  }
}

/** Dashboard + Telegram fan-out on completion/failure. */
async function sendCompletionNotification(job, result) {
  if (!job.notify_on_complete) return

  const raw = job.notify_on_complete
  const channels = raw === 'both' ? ['dashboard', 'telegram'] : raw.split(',').map(s => s.trim())
  const successMessage = (result?.summary || '').trim()
  const failureMessage = `❌ Scheduled job failed: ${job.title}\n${result?.error || 'Unknown error'}`

  for (const channel of channels) {
    if (channel === 'dashboard') {
      emitNotification({
        type: result?.error ? 'job_failed' : 'job_complete',
        title: job.title,
        message: result?.error ? failureMessage : successMessage,
        metadata: { job_id: job.id, job_type: job.type },
      })
    } else if (channel === 'telegram') {
      const { execFile } = await import('node:child_process')
      const message = (result?.error ? failureMessage : successMessage).substring(0, 4000)
      execFile('openclaw', ['message', 'send', '--channel', 'telegram', '--target', '6869966788', '--message', message],
        { timeout: 30_000 },
        (err) => {
          if (err) console.error('[Scheduler] Telegram notification failed:', err.message)
          else console.log('[Scheduler] Telegram notification sent')
        },
      )
    }
  }
}
