/**
 * @module dex/completionReportService
 * §04 §7 — project completion report. Fires when a project reaches the
 * `maintain` stage (gate launch → maintain approved). Produces three
 * deliverables:
 *   1. Markdown artefact saved to <project>/docs/reports/completion-<ts>.md
 *   2. Long message posted to the per-project Dex session
 *   3. PROJECT_COMPLETED audit — the notification dispatcher projects it
 *      to chat + Telegram + app per NOTIFICATION_RULES.
 *
 * Rolls up decision_json from each task's latest attempt so the report can
 * show engine/tier distribution and override counts without re-querying.
 *
 * Idempotent per project — a second call is a no-op (audit guard).
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §7
 */
import { writeFileSync, mkdirSync, existsSync } from 'fs'
import { join, isAbsolute } from 'path'
import { getDb } from '../../db/sqlite.js'
import { logAudit } from '../../utils/audit.js'
import { findPathById as findProjectPathById } from '../../repos/projectRepo.js'
import { resolveProjectPath } from '../projectService.js'
import * as sessionService from './sessionService.js'
import * as settingsService from './settingsService.js'

/**
 * Generate and deliver the completion report for a project.
 *
 * Two modes, resolved from `ctx`:
 *   - Final (`ctx` omitted OR ctx.fromStage='launch' + ctx.toStage='maintain'):
 *     full project roll-up, logs PROJECT_COMPLETED, fires COMPLETION_REVIEW_OFFERED
 *     when the review-offer policy allows. Idempotent via PROJECT_COMPLETED audit.
 *   - Stage (any other transition in `ctx`): stage-scoped checkpoint, logs
 *     STAGE_REPORT_POSTED, no review offer. Idempotent per (projectId, toStage).
 *
 * @param {string} projectId
 * @param {{fromStage: string, toStage: string}} [ctx]
 * @returns {{status: 'posted'|'skipped', reason?: string, report_path?: string, stats?: object}}
 */
export function generateCompletionReport(projectId, ctx) {
  if (!projectId) throw new Error('generateCompletionReport: projectId required')

  const isFinalReport = !ctx || (ctx.fromStage === 'launch' && ctx.toStage === 'maintain')
  const stageCtx = isFinalReport ? null : ctx

  if (stageCtx) {
    if (hasStageReportBeenPosted(projectId, stageCtx.toStage)) {
      return { status: 'skipped', reason: 'already_posted' }
    }
  } else if (hasReportBeenPosted(projectId)) {
    return { status: 'skipped', reason: 'already_posted' }
  }

  const db = getDb()
  const project = db.prepare('SELECT id, name, stage, total_cost_usd, cost_updated_at, published_url, path FROM projects WHERE id = ?').get(projectId)
  if (!project) {
    return { status: 'skipped', reason: 'project_not_found' }
  }

  const stats = gatherStats(projectId, project, stageCtx ? { stageFilter: stageCtx.fromStage } : {})

  // Slice 06 — decide whether to include the review offer. Skipped when a
  // cadence-driven review ran for this project within the configured
  // window (hook for slice 8). Default is 0 hours = never skip. Stage
  // reports never include the offer — they're checkpoints, not endings.
  const includeOffer = stageCtx ? false : shouldIncludeReviewOffer(projectId)
  const expiryHours = Number(settingsService.get('completion_review_expiry_hours', 24)) || 24
  const renderOpts = stageCtx
    ? { kind: 'stage', includeOffer: false, fromStage: stageCtx.fromStage, toStage: stageCtx.toStage }
    : { includeOffer, expiryHours }
  const body = renderReport(project, stats, renderOpts)

  // 1. Disk artefact — stage reports get a stage-scoped filename so the
  // Report tab can differentiate at a glance.
  const reportPath = writeDiskArtefact(
    projectId,
    body,
    stageCtx ? { prefix: `stage-${stageCtx.fromStage}-` } : {},
  )

  // 2. Chat message — kind flips so UI filters can tell stage/final apart.
  const session = sessionService.ensureProjectSession(projectId)
  const chatMeta = stageCtx
    ? {
      kind: 'stage_report',
      from_stage: stageCtx.fromStage,
      to_stage: stageCtx.toStage,
      report_path: reportPath,
      stats_summary: {
        tasks: stats.totalTasks,
        total_cost_usd: stats.totalCost,
      },
    }
    : {
      kind: 'completion_report',
      report_path: reportPath,
      stats_summary: {
        tasks: stats.totalTasks,
        total_cost_usd: stats.totalCost,
        vetoes: stats.vetoCount,
        overrides: stats.overrideCount,
      },
    }
  sessionService.addMessage(session.id, {
    role: 'dex',
    body,
    meta_json: JSON.stringify(chatMeta),
  })

  // 3. Audit — diverges by path so downstream consumers (notificationDispatcher,
  // e2eSmokeService, intentParser) can keep treating PROJECT_COMPLETED as
  // "project reached maintain" without stage fires polluting the signal.
  if (stageCtx) {
    logAudit(
      db,
      'STAGE_REPORT_POSTED',
      'project',
      projectId,
      projectId,
      `Stage report: ${stageCtx.fromStage} → ${stageCtx.toStage} · ${project.name}`,
      {
        project_name: project.name,
        from_stage: stageCtx.fromStage,
        to_stage: stageCtx.toStage,
        report_path: reportPath,
        tasks: stats.totalTasks,
        total_cost_usd: stats.totalCost,
      },
      'dex',
    )
    return {
      status: 'posted',
      report_path: reportPath,
      stats,
      kind: 'stage',
      from_stage: stageCtx.fromStage,
      to_stage: stageCtx.toStage,
    }
  }

  const daysSpan = computeProjectDays(stats.perTask)
  logAudit(
    db,
    'PROJECT_COMPLETED',
    'project',
    projectId,
    projectId,
    `Project completed: ${project.name}`,
    {
      project_name: project.name,
      report_path: reportPath,
      report_url: project.published_url || reportPath,
      tasks: stats.totalTasks,
      total_cost_usd: stats.totalCost,
      days: daysSpan,
    },
    'dex',
  )

  // 4. Slice 06 — record the review offer audit when the report body
  // includes it. The intent parser uses this audit's timestamp to
  // resolve a CEO "yes" / "do it" reply to review_project within the
  // expiry window.
  if (includeOffer) {
    logAudit(
      db,
      'COMPLETION_REVIEW_OFFERED',
      'project',
      projectId,
      projectId,
      `Review offer posted for project: ${project.name}`,
      { project_name: project.name, report_path: reportPath },
      'dex',
    )
  }

  return { status: 'posted', report_path: reportPath, stats, offerIncluded: includeOffer }
}

/**
 * Slice 06 — decide whether to append the "Want me to review?" offer to
 * the completion report. Skipped when a cadence-driven review ran for
 * this project within completion_review_cadence_dedup_hours. Default 0
 * means never skip — the hook always offers.
 *
 * The cadence lookup is by source='dex_project_review' in audit_log —
 * slice 8 (autonomous cadence) will log that event type when the
 * cadence fires. Safe to return true today even if the setting is >0,
 * since no cadence audits exist yet.
 */
function shouldIncludeReviewOffer(projectId) {
  const dedupHours = Number(settingsService.get('completion_review_cadence_dedup_hours', 0)) || 0
  if (dedupHours <= 0) return true
  try {
    const cutoff = new Date(Date.now() - dedupHours * 60 * 60 * 1000).toISOString()
    const recent = getDb().prepare(
      `SELECT id FROM audit_log
        WHERE project_id = ?
          AND event_type = 'REVIEW_PROJECT_CADENCE_FIRED'
          AND created_at >= ?
        LIMIT 1`,
    ).get(projectId, cutoff)
    return !recent
  } catch {
    return true
  }
}

function computeProjectDays(perTask) {
  // Span from first task's start to last task's completion in whole days,
  // derived from per-task duration data. Returns null when we lack times.
  const starts = perTask.map(t => t.duration_ms).filter(Boolean)
  if (starts.length === 0) return null
  const totalMs = starts.reduce((s, ms) => s + ms, 0)
  return Math.max(1, Math.round(totalMs / (1000 * 60 * 60 * 24)))
}

function hasReportBeenPosted(projectId) {
  const row = getDb().prepare(`
    SELECT id FROM audit_log
    WHERE event_type = 'PROJECT_COMPLETED' AND project_id = ?
    LIMIT 1
  `).get(projectId)
  return !!row
}

// Phase 3a §012 — per (projectId, toStage) guard for stage reports. Mirrors
// standupService.hasStandupBeenPosted so every_stage mode doesn't double-post
// when a gate advance is replayed.
function hasStageReportBeenPosted(projectId, toStage) {
  const row = getDb().prepare(`
    SELECT id FROM audit_log
    WHERE event_type = 'STAGE_REPORT_POSTED'
      AND project_id = ?
      AND json_extract(metadata_json, '$.to_stage') = ?
    LIMIT 1
  `).get(projectId, toStage)
  return !!row
}

// ─── Stats gathering ──────────────────────────────────────────────────────

function gatherStats(projectId, project, { stageFilter } = {}) {
  const db = getDb()
  const tasks = stageFilter
    ? db.prepare(`
        SELECT id, title, stage, status, department_id, task_type, completed_at
        FROM tasks WHERE project_id = ? AND stage = ?
      `).all(projectId, stageFilter)
    : db.prepare(`
        SELECT id, title, stage, status, department_id, task_type, completed_at
        FROM tasks WHERE project_id = ?
      `).all(projectId)

  const engineDist = {}
  const tierDist = { 1: 0, 2: 0, 3: 0 }
  const perTask = []
  let manualCount = 0
  let orchestratedCount = 0
  let vetoCount = 0
  let overrideCount = 0

  const attemptStmt = db.prepare(`
    SELECT engine_used, cost_usd, decision_json, completed_at, started_at
    FROM task_run_attempts
    WHERE task_id = ?
    ORDER BY started_at DESC LIMIT 1
  `)

  for (const task of tasks) {
    const attempt = attemptStmt.get(task.id)
    const decision = safeParseDecision(attempt?.decision_json)
    const engine = attempt?.engine_used || decision?.chosen?.engine || '—'
    engineDist[engine] = (engineDist[engine] || 0) + 1
    const tier = decision?.chosen?.tier
    if (tier === 1 || tier === 2 || tier === 3) tierDist[tier] += 1
    if (decision?.decided_by === 'ceo_manual') manualCount += 1
    else if (decision?.decided_by) orchestratedCount += 1
    if (decision?.veto) vetoCount += 1
    if (decision?.override?.type) overrideCount += 1
    perTask.push({
      title: task.title,
      department: task.department_id,
      engine,
      model: decision?.chosen?.model ?? null,
      tier: tier ?? null,
      cost_usd: attempt?.cost_usd ?? 0,
      duration_ms: attempt?.completed_at && attempt?.started_at
        ? new Date(attempt.completed_at).getTime() - new Date(attempt.started_at).getTime()
        : null,
      status: task.status,
    })
  }

  const totalTasks = tasks.length
  // tasks.status enum set by taskRepo.markDone is 'done' — 'completed'
  // never actually appears in the wild. Every stage report before this
  // fix rendered `Tasks completed: 0 / N`. Sibling to concern #006.
  const completedTasks = tasks.filter(t => t.status === 'done').length
  // When scoped to a stage, project.total_cost_usd would over-report (it's
  // project-wide). Always sum perTask in that case.
  const totalCost = stageFilter
    ? perTask.reduce((s, t) => s + (t.cost_usd || 0), 0)
    : (project.total_cost_usd ?? perTask.reduce((s, t) => s + (t.cost_usd || 0), 0))
  const openProposals = listOpenProposals(projectId)

  return {
    totalTasks,
    completedTasks,
    manualCount,
    orchestratedCount,
    engineDist,
    tierDist,
    vetoCount,
    overrideCount,
    totalCost,
    perTask,
    openProposals,
  }
}

function safeParseDecision(json) {
  if (!json) return null
  try { return JSON.parse(json) } catch { return null }
}

function listOpenProposals(projectId) {
  try {
    return getDb().prepare(`
      SELECT id, title, status FROM proposals
      WHERE project_id = ? AND status IN ('pending', 'open')
    `).all(projectId)
  } catch {
    return []
  }
}

// ─── Render ───────────────────────────────────────────────────────────────

function renderReport(project, stats, { includeOffer = true, expiryHours = 24, kind = 'project', fromStage, toStage } = {}) {
  const lines = []
  const now = new Date().toISOString()
  if (kind === 'stage') {
    lines.push(`# ${project.name} — Stage Report (${fromStage} → ${toStage})`)
    lines.push(`_Generated ${now} · scope: ${fromStage} stage_`)
  } else {
    lines.push(`# ${project.name} — Completion Report`)
    lines.push(`_Generated ${now}_`)
  }
  lines.push('')
  lines.push('## Summary')
  lines.push(`- Tasks completed: ${stats.completedTasks} / ${stats.totalTasks} (manual: ${stats.manualCount}, orchestrated: ${stats.orchestratedCount})`)
  lines.push(`- Total cost: $${stats.totalCost.toFixed(2)}`)
  lines.push('')
  lines.push('## Decisions')
  lines.push(`- Engine distribution: ${formatDistribution(stats.engineDist)}`)
  lines.push(`- Tier distribution: tier-1 ${stats.tierDist[1]}, tier-2 ${stats.tierDist[2]}, tier-3 ${stats.tierDist[3]}`)
  lines.push(`- Quality-floor vetoes: ${stats.vetoCount}`)
  lines.push(`- CEO-pinned overrides: ${stats.overrideCount}`)
  lines.push('')
  lines.push('## Per-task roll-up')
  if (stats.perTask.length === 0) {
    lines.push('_No tasks recorded._')
  } else {
    lines.push('| Task | Dept | Engine/Model | Tier | Cost | Status |')
    lines.push('|---|---|---|---|---|---|')
    for (const t of stats.perTask) {
      const engineModel = t.model ? `${t.engine}/${t.model}` : t.engine
      const tier = t.tier ?? '—'
      lines.push(`| ${escapeCell(t.title)} | ${t.department || '—'} | ${engineModel} | ${tier} | $${(t.cost_usd || 0).toFixed(2)} | ${t.status} |`)
    }
  }
  lines.push('')
  lines.push('## Risks & follow-ups')
  if (stats.openProposals.length === 0) {
    lines.push('- No open proposals')
  } else {
    for (const p of stats.openProposals) {
      lines.push(`- Proposal "${p.title}" (${p.status})`)
    }
  }
  lines.push('')
  lines.push('## Artefacts')
  lines.push(`- Repo: ${project.path || '—'}`)
  lines.push(`- Published URL: ${project.published_url || '—'}`)

  // Slice 06 §5.6 — review offer appended as the last section so it's
  // the final thing in the CEO's view of the report. Short-circuits
  // when cadence dedup has recently fired a review. Never appears on
  // stage reports — those are checkpoints, not project endings.
  if (includeOffer && kind !== 'stage') {
    const windowText = formatExpiryWindow(expiryHours)
    lines.push('')
    lines.push('---')
    lines.push('')
    lines.push(`**Want me to review what we built and propose improvements?** Reply \`yes\` (or "review it" / "go ahead and review") within ${windowText} and I'll run a project review — Stitch, Rift, Nova, and Echo will each look at the codebase and file findings as tasks and proposals.`)
  }
  return lines.join('\n')
}

/**
 * Render the expiry window in whichever unit reads naturally —
 * 24 → "24 hours", 48 → "2 days", 72 → "3 days", etc. Keeps the
 * offer body readable regardless of what CEO sets
 * completion_review_expiry_hours to.
 */
function formatExpiryWindow(hours) {
  if (hours <= 0) return '0 hours'
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

function formatDistribution(dist) {
  const entries = Object.entries(dist)
  if (entries.length === 0) return 'none'
  return entries.map(([k, v]) => `${k}: ${v}`).join(', ')
}

function escapeCell(s) {
  return String(s).replace(/\|/g, '\\|')
}

// ─── Disk write ───────────────────────────────────────────────────────────

function writeDiskArtefact(projectId, body, { prefix = 'completion-' } = {}) {
  const projectPath = findProjectPathById(projectId)
  if (!projectPath) {
    // Without a path we can still deliver the chat + notification — just
    // skip the disk artefact and record null.
    return null
  }
  const absBase = isAbsolute(projectPath) ? projectPath : resolveProjectPath(projectPath)
  const reportsDir = join(absBase, 'docs', 'reports')
  try {
    if (!existsSync(reportsDir)) mkdirSync(reportsDir, { recursive: true })
    const filename = `${prefix}${new Date().toISOString().replace(/[:.]/g, '-')}.md`
    const fullPath = join(reportsDir, filename)
    writeFileSync(fullPath, body, 'utf8')
    return fullPath
  } catch (err) {
    // Disk write failures must never block the chat message + audit. Log and
    // return null so the caller records the partial delivery.
    console.warn('[completionReport] disk write failed:', err.message)
    return null
  }
}

/**
 * Slice 06 — resolve the most recent COMPLETION_REVIEW_OFFERED audit for a
 * project, but only if it's inside the expiry window. Returns
 * { project_id, offered_at } or null.
 *
 * Callers pass this into intentParser.parseIntent(text, {ctx:
 * {pendingCompletionReview}}). A bare "yes" from the CEO within the window
 * then resolves to review_project instead of 'unknown'. Outside the window,
 * the offer has expired and the reply is ignored.
 */
export function getPendingCompletionReview(projectId) {
  if (!projectId) return null
  const expiryHours = Number(settingsService.get('completion_review_expiry_hours', 24)) || 24
  const cutoff = new Date(Date.now() - expiryHours * 60 * 60 * 1000).toISOString()
  try {
    const row = getDb().prepare(
      `SELECT id, created_at FROM audit_log
        WHERE project_id = ?
          AND event_type = 'COMPLETION_REVIEW_OFFERED'
          AND created_at >= ?
        ORDER BY created_at DESC LIMIT 1`,
    ).get(projectId, cutoff)
    if (!row) return null
    return { project_id: projectId, offered_at: row.created_at }
  } catch {
    return null
  }
}

export const __test__ = { gatherStats, renderReport, hasReportBeenPosted, hasStageReportBeenPosted, writeDiskArtefact, shouldIncludeReviewOffer }
