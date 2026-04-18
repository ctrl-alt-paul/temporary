/**
 * Unified Scheduler — tick-based job runner replacing scanScheduler.
 * Checks work_queue every 60s for due jobs and dispatches them.
 * @module server/services/schedulerService
 */

import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile as execFileCb } from 'node:child_process'
import * as workQueueService from './workQueueService.js'
import { getDb } from '../db/sqlite.js'
import * as jobRunLogService from './jobRunLogService.js'
import * as taskRunner from './taskRunnerService.js'
import { createAndExecuteScan } from './scanRunService.js'
import * as gatewayHttpClient from './gatewayHttpClient.js'
import * as scanProfileRepo from '../repos/scanProfileRepo.js'
import { setSessionLabel } from './gatewayWsUtil.js'
import { ensureMemoryFile, getMemoryPath } from './jobMemoryService.js'
import { calculateCost } from './costCalcService.js'
import { emitNotification } from '../utils/notifications.js'
import { extractFinalOutput } from '../utils/extractFinalOutput.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const MEMORY_PROMPT_TEMPLATE = readFileSync(join(__dirname, '..', 'prompts', 'scheduled-job-memory.md'), 'utf-8')

// ─── State ──────────────────────────────────────────────────────────────────

let intervalId = null
let running = false
// Legacy monthlyBudget state retained as a compatibility shim — the unified
// budget gate (dex/gates/budgetGate.js) is now the authoritative enforcement
// layer inside tick(). setMonthlyBudget() writes through to the seed gate
// row so old callers still work. Task #39.
let monthlyBudget = 10.0
const MAX_CONCURRENT = 2
const RETRY_BACKOFFS = [60_000, 300_000, 900_000] // 60s, 5m, 15m

/** Allowlisted commands for system jobs — keys are logical names, values are absolute binary paths. */
const SYSTEM_COMMAND_ALLOWLIST = {
  qmd: '/home/paul/.npm-global/bin/qmd',
  echo: '/usr/bin/echo',
  date: '/usr/bin/date',
  uptime: '/usr/bin/uptime',
}

/** Default environment for system job child processes (QMD needs XDG paths to find the right index). */
const SYSTEM_JOB_ENV = {
  ...process.env,
  XDG_CONFIG_HOME: '/home/paul/.openclaw/agents/main/qmd/xdg-config',
  XDG_CACHE_HOME: '/home/paul/.openclaw/agents/main/qmd/xdg-cache',
  PATH: '/home/paul/.npm-global/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin:/bin',
}

/** Track running system job child processes for stopJob cancellation */
const runningSystemProcesses = new Map()

// ─── Public API ─────────────────────────────────────────────────────────────

export function startScheduler(intervalMs = 60_000) {
  if (running) return
  running = true
  migrateScanProfiles()
  intervalId = setInterval(() => tick(), intervalMs)
  console.log(`[Scheduler] Started — checking every ${intervalMs / 1000}s`)
}

export function stopScheduler() {
  if (!running) return
  if (intervalId) clearInterval(intervalId)
  intervalId = null
  running = false
  console.log('[Scheduler] Stopped')
}

/**
 * Compatibility shim: update the seed dollar/month gate row. Old callers
 * (routes/scheduler.js PUT /api/scheduler/budget) still work; the actual
 * enforcement happens in tick() via budgetGateService.check(). Task #39.
 */
export function setMonthlyBudget(budget) {
  monthlyBudget = Math.max(0, Number(budget) || 0)
  try {
    getDb().prepare(
      `UPDATE dex_budget_gates SET limit_value = ?, updated_at = datetime('now')
       WHERE scope = 'global' AND dimension = 'dollar' AND period = 'month'`
    ).run(monthlyBudget)
  } catch (err) {
    console.warn('[Scheduler] setMonthlyBudget shim failed to update gate row:', err.message)
  }
}

export function getStatus() {
  const queued = workQueueService.list({ status: 'queued' }).length
  const scheduled = workQueueService.list({ status: 'scheduled' }).length
  const runningJobs = workQueueService.getRunning().length
  const failed = workQueueService.list({ status: 'failed' }).length
  const paused = workQueueService.list({ status: 'paused' }).length

  // Monthly spend from job_run_log (current calendar month)
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString()
  const costData = workQueueService.getCostForPeriod(monthStart, monthEnd)

  return {
    running,
    monthlySpend: Math.round((costData?.total || 0) * 10000) / 10000,
    monthlyBudget,
    jobCounts: { queued, scheduled, running: runningJobs, failed, paused },
  }
}

export async function runJobNow(jobId) {
  const job = workQueueService.getById(jobId)
  if (!job) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  const runningCount = workQueueService.getRunning().length
  if (runningCount >= MAX_CONCURRENT) {
    workQueueService.update(jobId, {})
    return { queued: true, message: 'At max concurrency, job will run on next tick' }
  }

  await executeJob(job)
  return { ok: true }
}

export async function stopJob(jobId) {
  const job = workQueueService.getById(jobId)
  if (!job) throw Object.assign(new Error('Job not found'), { statusCode: 404 })

  try {
    if (job.type === 'task' && job.task_id) {
      await taskRunner.abortTask(job.task_id)
    } else if (job.type === 'pipeline' && job.project_id) {
      await taskRunner.cancelPipeline(job.project_id)
    } else if (job.type === 'system') {
      killSystemProcess(jobId)
    }
  } catch (err) {
    console.error(`[Scheduler] Error stopping job ${jobId}:`, err.message)
  }

  workQueueService.cancel(jobId)
  return { ok: true }
}

// ─── Core Tick ──────────────────────────────────────────────────────────────

async function tick() {
  try {
    const now = new Date().toISOString()
    const dueJobs = workQueueService.getDueJobs(now)

    for (const job of dueJobs) {
      const runningCount = workQueueService.getRunning().length
      if (runningCount >= MAX_CONCURRENT) {
        console.log('[Scheduler] At max concurrency, deferring remaining jobs')
        break
      }

      // Budget pre-flight (per-job cap)
      if (job.budget_cap_usd) {
        const recentRuns = jobRunLogService.getRecent(job.id, 3)
        if (recentRuns.length > 0) {
          const avgCost = recentRuns.reduce((sum, r) => sum + (r.actual_cost_usd || 0), 0) / recentRuns.length
          if (avgCost > job.budget_cap_usd * 1.2) {
            console.log(`[Scheduler] Job "${job.title}" avg cost ($${avgCost.toFixed(2)}) exceeds 120% of cap ($${job.budget_cap_usd}), auto-pausing`)
            workQueueService.pause(job.id)
            continue
          }
        }
      }

      // Budget gate (Phase B / task #39) — routes through the unified
      // budgetGateService. Supersedes the hardcoded monthlyBudget path;
      // the seed row in migration 063 preserves the $10/month behaviour.
      // In bootstrap period (first 7 days of snapshots), the gate returns
      // 'allow' unconditionally so thin data doesn't wedge the scheduler.
      const gate = await (await import('./dex/gates/budgetGate.js')).check('run_job', {
        projectId: job.project_id || null,
        mode: 'manual',  // scheduler-initiated jobs — not Dex autonomy
      })
      if (gate.action === 'stop') {
        console.log(`[Scheduler] Budget gate STOP (${gate.reason}), skipping "${job.title}"`)
        continue
      }
      if (gate.action === 'approve-first') {
        console.log(`[Scheduler] Budget gate wants approval for "${job.title}" — skipping until CEO resumes`)
        continue
      }

      // Orphan task check
      if (job.type === 'task' && !job.task_id) {
        console.log(`[Scheduler] Job "${job.title}" is type=task but has no task_id, auto-cancelling`)
        jobRunLogService.create({ job_id: job.id, status: 'cancelled', started_at: new Date().toISOString() })
        workQueueService.markFailed(job.id, 'Auto-cancelled: task_id is null')
        continue
      }

      // Stage-gate check for plan-materialised rows (Gloworm 2.3 safety fix).
      // If the row's predecessor isn't done OR the project stage hasn't
      // advanced, we defer. Per Paul's rule (Gloworm 2.3 retro):
      //   - push scheduled_at + next_run_at forward by the project's
      //     reschedule_buffer_min (default 30 min)
      //   - increment reschedule_attempts
      //   - on the 3rd block (attempts >= max_reschedule_attempts), PAUSE
      //     this row + all remaining plan siblings so they stop firing;
      //     CEO can resume manually once the root cause is handled.
      if (job.type === 'task' && job.task_id && job.plan_id) {
        const block = checkPlanGate(job)
        if (block) {
          const firstBlock = job.error !== block.reason
          console.log(`[Scheduler] Gate-deferring "${job.title}" (attempt ${(job.reschedule_attempts || 0) + 1}): ${block.reason}`)
          if (!block.deferable) {
            workQueueService.cancel(job.id)
            jobRunLogService.create({ job_id: job.id, status: 'cancelled', started_at: new Date().toISOString() })
            continue
          }
          const { getDb: _getDb } = await import('../db/sqlite.js')
          const db = _getDb()
          const proj = db.prepare(
            'SELECT reschedule_buffer_min, max_reschedule_attempts FROM projects WHERE id = ?',
          ).get(job.project_id) || {}
          const bufferMin = proj.reschedule_buffer_min ?? 30
          const maxAttempts = proj.max_reschedule_attempts ?? 2
          const attempts = (job.reschedule_attempts || 0) + 1

          if (attempts > maxAttempts) {
            // Pause this row + all later plan siblings. Scheduler skips
            // paused rows naturally (status IN queued|scheduled in getDueJobs).
            const paused = db.prepare(
              `UPDATE work_queue
               SET status = 'paused',
                   error = ?,
                   updated_at = datetime('now')
               WHERE plan_id = ?
                 AND status IN ('queued', 'scheduled')
                 AND (id = ? OR plan_sequence >= ?)`,
            ).run(
              `paused: ${block.reason} (after ${maxAttempts} reschedules)`,
              job.plan_id, job.id, job.plan_sequence ?? -1,
            )
            emitNotification({
              type: 'plan.paused_reschedule_exhausted',
              severity: 'warn',
              title: 'Plan paused — reschedule attempts exhausted',
              message: `"${job.title}" was deferred ${maxAttempts} times because ${block.reason.replace(/_/g, ' ')}. Paused this row + ${paused.changes - 1} downstream rows. Resume when the upstream gate opens.`,
              project_id: job.project_id,
            })
            continue
          }

          // Shift scheduled_at + next_run_at forward by the buffer, bump
          // attempts, record the reason.
          const now = Date.now()
          const originalScheduled = job.scheduled_at ? new Date(job.scheduled_at).getTime() : now
          const nextSlot = Math.max(originalScheduled, now) + bufferMin * 60 * 1000
          const nextIso = new Date(nextSlot).toISOString()
          db.prepare(
            `UPDATE work_queue
               SET scheduled_at = ?,
                   next_run_at = ?,
                   reschedule_attempts = ?,
                   error = ?,
                   updated_at = datetime('now')
             WHERE id = ?`,
          ).run(nextIso, nextIso, attempts, block.reason, job.id)
          if (firstBlock) {
            emitNotification({
              type: 'task.gate_waiting',
              severity: 'warn',
              title: `Task rescheduled waiting on stage gate`,
              message: `"${job.title}" deferred by ${bufferMin} min (${block.reason.replace(/_/g, ' ')}). Attempt ${attempts}/${maxAttempts}.`,
              project_id: job.project_id,
            })
          }
          continue
        }
      }

      await executeJob(job)
    }
  } catch (err) {
    console.error('[Scheduler] Tick error:', err.message)
  }
}

// ─── Plan-row gating ────────────────────────────────────────────────────────

/**
 * Safety gate for plan-materialised work_queue rows (type=task + plan_id).
 * Returns null to allow dispatch, or {reason} to defer. Three guards:
 *
 *  1. Task stage must match project.stage. If project is BEHIND the task's
 *     stage, the gate hasn't opened yet — defer. If project is AHEAD, the
 *     row is stale (e.g. CEO sent the stage back); skip.
 *  2. The predecessor plan row (by plan_sequence - 1) must be completed.
 *  3. The predecessor's TASK must be status='done' — meaning its deliverable
 *     was approved. A completed work_queue row whose task sits at 'review'
 *     still has an unapproved deliverable; the next row waits.
 *
 * Gloworm 2.3 exposed the consequence of running without these guards: the
 * scheduler dispatched design→build→test tasks in 15-min increments while
 * none of the deliverables were approved and the stage was still 'build'.
 *
 * @param {Object} job work_queue row
 * @returns {null | {reason: string, deferable: boolean}}
 */
function checkPlanGate(job) {
  const db = getDb()

  const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(job.project_id)
  const task = db.prepare('SELECT stage, status FROM tasks WHERE id = ?').get(job.task_id)
  if (!project || !task) return null

  const stageOrder = ['spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow']
  const projectIdx = stageOrder.indexOf(project.stage)
  const taskIdx = stageOrder.indexOf(task.stage)

  if (taskIdx === -1 || projectIdx === -1) return null

  if (projectIdx < taskIdx) {
    return {
      reason: `stage_gate_not_open: project at "${project.stage}", task needs "${task.stage}"`,
      deferable: true,
    }
  }
  if (projectIdx > taskIdx) {
    return {
      reason: `stage_already_past: project at "${project.stage}", task was for "${task.stage}"`,
      deferable: false,
    }
  }

  // Predecessor checks — only if this row has a plan_sequence > 0.
  if (job.plan_sequence != null && job.plan_sequence > 0 && job.plan_id) {
    const prev = db.prepare(
      `SELECT wq.status as wq_status, t.status as t_status, wq.title
       FROM work_queue wq
       LEFT JOIN tasks t ON t.id = wq.task_id
       WHERE wq.plan_id = ? AND wq.plan_sequence = ?`,
    ).get(job.plan_id, job.plan_sequence - 1)
    if (prev) {
      if (prev.wq_status !== 'completed') {
        return {
          reason: `predecessor_not_completed: prior row "${prev.title}" is "${prev.wq_status}"`,
          deferable: true,
        }
      }
      if (prev.t_status && prev.t_status !== 'done') {
        return {
          reason: `predecessor_deliverable_not_approved: prior task "${prev.title}" is "${prev.t_status}"`,
          deferable: true,
        }
      }
    }
  }

  return null
}

// ─── Job Execution ──────────────────────────────────────────────────────────

async function executeJob(job) {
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

      const db = (await import('../db/sqlite.js')).getDb()
      db.prepare("UPDATE work_queue SET status = 'queued', next_run_at = ?, updated_at = datetime('now') WHERE id = ?")
        .run(nextRetry, job.id)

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

// ─── Dispatch by Type ───────────────────────────────────────────────────────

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

async function dispatch(job) {
  // §02 §4.6 — derive execution mode from who created the job:
  //   created_by='dex' or any sub-agent → orchestrated (Dex judgment active)
  //   created_by='ceo' or missing       → manual (CEO intent preserved)
  const runCtx = deriveRunCtxFromJob(job)

  switch (job.type) {
    case 'task':
      await taskRunner.runTask(job.task_id, { model: job.model_override, ...runCtx })
      return { summary: `Task ${job.task_id} completed` }

    case 'pipeline':
      const pConfig = job.config_json ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json) : {}
      await taskRunner.runPipeline(job.project_id, pConfig.fromStage || 'build', { model: job.model_override, ...runCtx })
      return { summary: `Pipeline for project ${job.project_id} completed` }

    case 'scan': {
      const config = job.config_json || '{}'
      const parsed = typeof config === 'string' ? JSON.parse(config) : config
      createAndExecuteScan(
        parsed.mode || 'open',
        parsed.depth || 'quick',
        typeof config === 'string' ? config : JSON.stringify(config),
        'scheduled',
        job.model_override
      )
      return { summary: `Scan completed (${parsed.mode}/${parsed.depth})` }
    }

    case 'generate_tasks': {
      const config = job.config_json ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json) : {}
      const prompt = config.prompt || `Generate tasks for project ${job.project_id}`
      const result = await gatewayHttpClient.chatCompletion('system:scheduled', [
        { role: 'user', content: prompt }
      ], { model: job.model_override })
      const genModel = job.model_override || 'openclaw/main'
      const genCost = calculateCost(genModel, result.usage?.prompt_tokens || 0, result.usage?.completion_tokens || 0)
      return { summary: result.text?.substring(0, 200) || 'Task generation completed', cost_usd: genCost }
    }

    case 'general': {
      const config = job.config_json ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json) : {}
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
      const db = (await import('../db/sqlite.js')).getDb()
      db.prepare("UPDATE work_queue SET notify_summary = ? WHERE id = ?")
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

// ─── System Job Execution ──────────────────────────────────────────────────

async function dispatchSystem(job) {
  const config = job.config_json ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json) : {}
  const steps = config.steps || []
  const results = []

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const cmdName = step.argv[0]
    const binaryPath = SYSTEM_COMMAND_ALLOWLIST[cmdName]
    if (!binaryPath) {
      throw new Error(`Command "${cmdName}" is not in the system job allowlist`)
    }

    const args = step.argv.slice(1)
    const timeoutMs = step.timeoutMs || 900_000 // 15 min default
    const cwd = step.cwd || process.cwd()

    console.log(`[Scheduler] System job "${job.title}" step ${i + 1}/${steps.length}: ${cmdName} ${args.join(' ')}`)

    const stepResult = await runSystemStep(job.id, binaryPath, args, { timeoutMs, cwd, env: { ...SYSTEM_JOB_ENV, ...(step.env || {}) } })
    results.push({ step: i, command: cmdName, args, ...stepResult })

    if (stepResult.exitCode !== 0) {
      throw new Error(`Step ${i + 1} (${cmdName}) failed with exit code ${stepResult.exitCode}: ${stepResult.stderr.slice(0, 500)}`)
    }
  }

  const summary = results.map(r => {
    const out = r.stdout?.trim().split('\n').pop() || ''
    const snippet = out.length > 80 ? out.slice(0, 77) + '...' : out
    return snippet ? `${r.command}: ${snippet}` : `${r.command}: exit ${r.exitCode}`
  }).join(' | ')
  return { summary: summary.slice(0, 500), output_json: { steps: results } }
}

/** Execute a single system step via execFile. Returns { stdout, stderr, exitCode, durationSec }. */
function runSystemStep(jobId, binaryPath, args, opts) {
  return new Promise((resolve) => {
    const startTime = Date.now()
    const child = execFileCb(binaryPath, args, {
      timeout: opts.timeoutMs,
      cwd: opts.cwd,
      env: opts.env,
      maxBuffer: 10 * 1024 * 1024, // 10 MB
    }, (err, stdout, stderr) => {
      runningSystemProcesses.delete(jobId)
      const durationSec = Math.round((Date.now() - startTime) / 1000)
      if (err) {
        resolve({
          stdout: stdout || '',
          stderr: stderr || err.message,
          exitCode: err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 1 : (err.code ?? 1),
          durationSec,
        })
      } else {
        resolve({ stdout: stdout || '', stderr: stderr || '', exitCode: 0, durationSec })
      }
    })
    runningSystemProcesses.set(jobId, child)
  })
}

/** Kill a running system job child process (SIGTERM, then SIGKILL after 5s grace). */
function killSystemProcess(jobId) {
  const child = runningSystemProcesses.get(jobId)
  if (!child) return
  console.log(`[Scheduler] Killing system process for job ${jobId}`)
  child.kill('SIGTERM')
  setTimeout(() => {
    try { child.kill('SIGKILL') } catch { /* already dead */ }
  }, 5000)
  runningSystemProcesses.delete(jobId)
}

// ─── Notifications ──────────────────────────────────────────────────────────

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
      const message = (result?.error ? failureMessage : successMessage).substring(0, 4000) // Telegram message limit
      execFile('openclaw', ['message', 'send', '--channel', 'telegram', '--target', '6869966788', '--message', message],
        { timeout: 30_000 },
        (err) => {
          if (err) console.error('[Scheduler] Telegram notification failed:', err.message)
          else console.log('[Scheduler] Telegram notification sent')
        }
      )
    }
  }
}

// ─── Scan Profile Migration ─────────────────────────────────────────────────

function migrateScanProfiles() {
  try {
    const existingScans = workQueueService.list({ type: 'scan' })
    if (existingScans.length > 0) return

    const profiles = scanProfileRepo.findEnabled()
    let migrated = 0

    for (const profile of profiles) {
      if (!profile.schedule) continue

      try {
        workQueueService.create({
          type: 'scan',
          title: `Scan: ${profile.name}`,
          description: `Migrated from scan profile ${profile.id}`,
          schedule_type: 'recurring',
          cron_expression: scheduleToCron(profile.schedule),
          budget_cap_usd: profile.budget_cap_usd || null,
          config_json: JSON.stringify({
            mode: profile.mode,
            depth: profile.depth,
            config: profile.config_json,
            profile_id: profile.id,
          }),
        })
        migrated++
      } catch (err) {
        console.error(`[Scheduler] Failed to migrate profile "${profile.name}":`, err.message)
      }
    }

    if (migrated > 0) {
      console.log(`[Scheduler] Migrated ${migrated} scan profile(s) to work queue`)
    }
  } catch (err) {
    console.error('[Scheduler] Profile migration error:', err.message)
  }
}

/** Convert simple schedule strings to cron expressions */
function scheduleToCron(schedule) {
  switch (schedule) {
    case 'hourly':  return '0 * * * *'
    case 'daily':   return '0 9 * * *'
    case 'weekly':  return '0 9 * * 1'
    case 'monthly': return '0 9 1 * *'
    default: {
      const minutes = Number(schedule)
      if (!isNaN(minutes) && minutes > 0) return `*/${minutes} * * * *`
      return '0 9 * * *'
    }
  }
}

// Exposed for unit testing — not part of the public API.
export const __test__ = { checkPlanGate }
