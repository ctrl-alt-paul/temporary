/**
 * Gate service — stage advancement with CEO approval gates.
 * Adapted from OPS stageEngine.ts for our SQLite + 9-stage lifecycle.
 *
 * Flow: requestAdvance() → pending approval → approve/reject
 * Gates are advisory per our design doc — CEO can override with rationale.
 *
 * Branch strategy (GitHub Lifecycle phase):
 * - Gate approve → squash-merge PS branch into main, delete branch, push to GitHub
 * - Send-back → delete PS branch, main untouched
 * - Backward-compatible: if no branch exists (pre-branch-strategy), falls back to legacy git ops
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../utils/audit.js'
import { findById as findProjectById, findPathById as findProjectPathById, updateStage as updateProjectStage, updateStageIfMatches } from '../repos/projectRepo.js'
import { countDoneByStage } from '../repos/taskRepo.js'
import { findPendingGateAdvance, findLatestPendingGateAdvance, updateMetadata as updateAuditMetadata } from '../repos/auditRepo.js'
import { createTask as createTaskViaService } from './taskService.js'
import { deleteEvidenceForTask } from './osEvidenceService.js'
import * as taskRepo from '../repos/taskRepo.js'
import { PROJECT_STAGES, gitCommitGate, gitResetToGate, getProject, resolveProjectPath } from './projectService.js'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(execChild)
import { mergeStageBranch, deleteStageBranch, findActiveStageBranch, pushToGithub, pushTag } from './githubService.js'
import { deleteTaskTranscripts } from './transcriptService.js'
import * as standupService from './dex/standupService.js'
import * as completionReportService from './dex/completionReportService.js'

/**
 * Merge a stage branch into main, commit gate tag, and push.
 * Shared by approveAdvancement and directAdvance.
 * @param {object} params
 * @param {string} params.projectId - project UUID
 * @param {string} params.fromStage - stage being completed
 * @returns {Promise<{ mergeResult: object|null, pushResult: object|null }>}
 */
async function mergeAndAdvanceStage({ projectId, fromStage }) {
  let mergeResult = null
  let pushResult = null
  const activeBranch = await findActiveStageBranch(projectId)

  if (activeBranch) {
    const taskCount = countDoneByStage(projectId, fromStage)?.c || 0

    mergeResult = await mergeStageBranch(projectId, activeBranch, fromStage, taskCount)

    // Tag for send-back capability
    try {
      await gitCommitGate(projectId, fromStage)
    } catch (e) {
      console.error('[Gate] gitCommitGate after merge failed:', e.message)
    }

    // Push to GitHub if enabled (non-blocking)
    pushResult = await pushToGithub(projectId)

    // Tag v1.0 on launch stage completion
    if (fromStage === 'launch') {
      try {
        const projPath = findProjectPathById(projectId)
        const cwd = resolveProjectPath(projPath)
        if (cwd) {
          await execAsync('git tag -f v1.0', { cwd, timeout: 5000 })
          await pushTag(projectId, 'v1.0')
        }
      } catch (e) {
        console.warn('[Gate] v1.0 tag failed:', e.message)
      }
    }
  } else {
    // Legacy path (pre-branch-strategy projects): git commit + tag
    try {
      await gitCommitGate(projectId, fromStage)
    } catch (e) {
      console.error('[Gate] gitCommitGate failed:', e.message)
    }
  }

  return { mergeResult, pushResult }
}

/**
 * Post-advance hooks shared by approveAdvancement and directAdvance.
 * Runs after the project stage has been updated and GATE_APPROVED logged.
 *
 * Bundles three stage-transition side-effects so every gate-advance path
 * fires them identically — the smoke harness, the orchestrator auto-advance
 * (orchestratorService.js), the pipeline after QA ship (pipelineExecutor.js),
 * the project-detail "Advance" button (StageContent.tsx → directAdvance) and
 * the CEO approve-gate tool all now get the same post-advance behaviour.
 *
 * Each hook is independently idempotent so a re-run cannot duplicate work:
 *   - README task creation: existing-row guard on (project_id, stage=launch, task_type=readme)
 *   - standupService.postStageStandup: hasStandupBeenPosted(projectId, toStage)
 *   - completionReportService.generateCompletionReport: hasReportBeenPosted(projectId)
 *
 * @param {object} params
 * @param {string} params.projectId
 * @param {string} params.fromStage
 * @param {string} params.toStage
 */
function afterStageAdvance({ projectId, fromStage, toStage }) {
  // Phase E §08 §3 — README task lives at launch, created once per project.
  if (fromStage === 'test' && toStage === 'launch') {
    try {
      const existing = getDb().prepare(
        "SELECT id FROM tasks WHERE project_id = ? AND stage = 'launch' AND task_type = 'readme'"
      ).get(projectId)
      if (!existing) {
        createTaskViaService({
          project_id: projectId,
          department_id: 'engineering',
          title: 'Update README',
          description: 'Regenerate README.md to reflect the shipped project.',
          stage: 'launch',
          priority: 'low',
          task_type: 'readme',
          sort_order: 999,
        })
        console.log(`[Gate] Auto-created README task at launch`)
      }
    } catch (e) {
      console.warn('[Gate] README task creation failed:', e.message)
    }
  }

  // Phase E §04 §6 — stage-boundary standup on every gate advance.
  try {
    standupService.postStageStandup(projectId, fromStage, toStage)
  } catch (e) {
    console.warn('[Gate] stage standup failed:', e.message)
  }

  // Phase 3a §012 — completion / stage reports driven by projects.reports_mode.
  //   null | 'final_only' | unknown → launch → maintain only (legacy default)
  //   'every_stage'                 → intermediate gates fire a stage report;
  //                                   launch → maintain fires the final report
  //   'off'                         → never fire (standup + README still run)
  try {
    const project = findProjectById(projectId)
    const raw = project?.reports_mode
    const mode = raw === 'every_stage' || raw === 'off' ? raw : 'final_only'
    const isFinal = fromStage === 'launch' && toStage === 'maintain'
    if (mode === 'off') {
      // no-op
    } else if (mode === 'every_stage') {
      completionReportService.generateCompletionReport(
        projectId,
        isFinal ? undefined : { fromStage, toStage },
      )
    } else if (isFinal) {
      completionReportService.generateCompletionReport(projectId)
    }
  } catch (e) {
    console.warn('[Gate] completion/stage report failed:', e.message)
  }
}

// Gate definitions per stage transition (matching gates.md)
const GATE_DEFINITIONS = {
  // Gate 1 (Brief Approval) is handled by the Ideas Lab → Dashboard approval flow
  // Projects start at 'spec' stage after brief approval
  spec_to_design:     { gate: 2, name: 'Spec Approval',          description: 'Product spec delivered and approved' },
  design_to_build:    { gate: 3, name: 'Design Approval',        description: 'UI/UX deliverables reviewed and approved' },
  build_to_test:      { gate: 4, name: 'Implementation Review',  description: 'Milestone PR reviewed and approved' },
  test_to_launch:     { gate: 5, name: 'Release Approval',       description: 'QA passes, release approved' },
  launch_to_maintain: { gate: null, name: 'Launch Complete',      description: 'Deployed and live' },
  maintain_to_grow:   { gate: null, name: 'Growth Decision',      description: 'CEO decides to invest in growth' },
}

function getStageIndex(stageKey) {
  return PROJECT_STAGES.findIndex(s => s.key === stageKey)
}

function getNextStage(currentKey) {
  const idx = getStageIndex(currentKey)
  if (idx < 0 || idx >= PROJECT_STAGES.length - 1) return null
  return PROJECT_STAGES[idx + 1].key
}

function getGateKey(fromStage, toStage) {
  return `${fromStage}_to_${toStage}`
}

// ─── Validation ─────────────────────────────────────────────────────────

export function validateAdvancement(projectId) {
  const project = findProjectById(projectId)
  if (!project) return { ok: false, reason: 'Project not found', nextStage: null }

  const nextStage = getNextStage(project.stage)
  if (!nextStage) return { ok: false, reason: 'Already at final stage', nextStage: null }

  const gateKey = getGateKey(project.stage, nextStage)
  const gateDef = GATE_DEFINITIONS[gateKey]

  // Check for pending advancement
  const pending = findPendingGateAdvance(projectId)
  if (pending) return { ok: false, reason: 'Advancement already pending', nextStage }

  // Stage-specific validation
  const tasks = taskRepo.findStageTasksAll(projectId, project.stage)

  let requirementMet = true
  let requirementText = ''

  switch (project.stage) {
    case 'spec':
    case 'design': {
      // Need at least one done task in current stage
      const doneTasks = tasks.filter(t => t.status === 'done')
      requirementMet = doneTasks.length > 0
      requirementText = `At least 1 completed task in ${project.stage} stage`
      break
    }
    case 'build': {
      // ALL build tasks must be done
      const buildDone = tasks.filter(t => t.status === 'done').length
      const buildTotal = tasks.length
      requirementMet = buildTotal > 0 && buildDone === buildTotal
      requirementText = buildTotal > 0 ? `All build tasks completed (${buildDone}/${buildTotal})` : 'No build tasks found'
      break
    }
    case 'test': {
      const qaDone = tasks.filter(t => t.status === 'done').length
      requirementMet = qaDone > 0
      requirementText = `At least 1 completed task in test stage`
      break
    }
    case 'launch':
      requirementMet = true
      requirementText = 'Ready to transition to maintenance'
      break
    default:
      requirementText = ''
  }

  // Phase E §08 §4 — additional checks across every stage:
  //   (a) current-stage tasks must all be done AND have approved deliverables
  //   (b) target stage must not have any queued/in-progress tasks
  //       (Gloworm 2.0: test→launch approved while a test-stage README task
  //        was still queued in the target stage)
  if (requirementMet) {
    const undoneOrUnapproved = findUndoneOrUnapprovedTasks(tasks)
    if (undoneOrUnapproved.length > 0) {
      const first = undoneOrUnapproved[0]
      return {
        ok: false,
        reason: `${undoneOrUnapproved.length} task(s) not done or deliverable not approved — first: "${first.title}" (${first.status}).`,
        nextStage,
        currentStage: project.stage,
        gateName: gateDef?.name ?? 'Stage Transition',
        gateNumber: gateDef?.gate,
        requirementText,
        taskCount: tasks.length,
        doneCount: tasks.filter(t => t.status === 'done').length,
      }
    }

    // Skip the target-stage check for final stages where the next stage
    // (maintain, grow) legitimately stays empty.
    if (nextStage && nextStage !== 'maintain' && nextStage !== 'grow') {
      const targetQueued = taskRepo.findStageTasksAll(projectId, nextStage)
        .filter(t => ['queued', 'in_progress', 'manual_in_progress', 'validating', 'pending_review', 'review', 'paused_quality_floor', 'paused_credits'].includes(t.status))
      if (targetQueued.length > 0) {
        return {
          ok: false,
          reason: `Target stage "${nextStage}" has ${targetQueued.length} un-completed task(s). Complete them before advancing.`,
          nextStage,
          currentStage: project.stage,
          gateName: gateDef?.name ?? 'Stage Transition',
          gateNumber: gateDef?.gate,
          requirementText,
          taskCount: tasks.length,
          doneCount: tasks.filter(t => t.status === 'done').length,
        }
      }
    }
  }

  return {
    ok: requirementMet,
    nextStage,
    currentStage: project.stage,
    gateName: gateDef?.name ?? 'Stage Transition',
    gateNumber: gateDef?.gate,
    requirementText,
    taskCount: tasks.length,
    doneCount: tasks.filter(t => t.status === 'done').length,
  }
}

/**
 * Phase E §08 §4.2 — return tasks in the current stage that are NOT fully
 * signed off: either their status is anything but 'done' or their active
 * deliverable is still pending_review / rejected.
 */
function findUndoneOrUnapprovedTasks(stageTasks) {
  const db = getDb()
  const offenders = []
  for (const t of stageTasks) {
    if (t.status !== 'done') {
      offenders.push(t)
      continue
    }
    const del = db.prepare(
      "SELECT status FROM task_deliverables WHERE task_id = ? AND archived_at IS NULL"
    ).get(t.id)
    if (del && del.status !== 'approved') offenders.push(t)
  }
  return offenders
}

// ─── Request Advancement ─────────────────────────────────────────────────

export function requestAdvancement(projectId, options = {}) {
  const validation = validateAdvancement(projectId)

  const override = options.override === true
  const rationale = (options.rationale || '').trim()

  if (!override && !validation.ok) {
    return { ok: false, reason: validation.reason || validation.requirementText, validation }
  }

  if (override && rationale.length < 10) {
    return { ok: false, reason: 'Override rationale must be at least 10 characters' }
  }

  const gateId = randomUUID()
  logAudit(getDb(), 'GATE_ADVANCE_REQUESTED', 'project', projectId, projectId,
    `Stage advance requested: ${validation.currentStage} → ${validation.nextStage}`,
    {
      pending: true,
      gateId,
      fromStage: validation.currentStage,
      toStage: validation.nextStage,
      gateName: validation.gateName,
      gateNumber: validation.gateNumber,
      override: override || undefined,
      rationale: override ? rationale : undefined,
    }
  )

  return { ok: true, gateId, validation }
}

// ─── Approve Advancement ─────────────────────────────────────────────────

export async function approveAdvancement(projectId, notes = '') {
  const project = findProjectById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Find pending gate request
  const pendingLog = findLatestPendingGateAdvance(projectId)

  if (!pendingLog) return { ok: false, reason: 'No pending advancement request' }

  const meta = JSON.parse(pendingLog.metadata_json)
  const { fromStage, toStage, gateId } = meta

  // ── Branch strategy: merge PS branch into main ──────────────────────────
  const { mergeResult, pushResult } = await mergeAndAdvanceStage({ projectId, fromStage })
  if (mergeResult && !mergeResult.ok) {
    return { ok: false, reason: `Branch merge failed: ${mergeResult.error}` }
  }

  // Conditional advance: if a concurrent caller already flipped the stage,
  // UPDATE matches zero rows and we bail before logging GATE_APPROVED or
  // firing afterStageAdvance. Closes the auto-advance double-fire race
  // surfaced by the 2026-04-22 smoke run.
  if (!updateStageIfMatches(projectId, fromStage, toStage)) {
    return { ok: false, reason: 'Stage changed concurrently — another caller advanced this gate', raced: true }
  }

  // Mark pending as resolved
  const resolvedMeta = { ...meta, pending: false, resolved: 'approved', resolvedAt: new Date().toISOString(), notes }
  updateAuditMetadata(pendingLog.id, JSON.stringify(resolvedMeta))

  logAudit(getDb(), 'GATE_APPROVED', 'project', projectId, projectId,
    `Stage advanced: ${fromStage} → ${toStage}`,
    {
      gateId, fromStage, toStage, notes: notes || undefined,
      mergeResult: mergeResult ? { ok: mergeResult.ok, hash: mergeResult.hash } : undefined,
      pushResult: pushResult ? { ok: pushResult.ok, pending: pushResult.pending } : undefined,
    }
  )

  afterStageAdvance({ projectId, fromStage, toStage })

  return { ok: true, fromStage, toStage, project: findProjectById(projectId) }
}

// ─── Reject Advancement ──────────────────────────────────────────────────

export function rejectAdvancement(projectId, reason = '') {
  const pendingLog = findLatestPendingGateAdvance(projectId)

  if (!pendingLog) return { ok: false, reason: 'No pending advancement request' }

  if (!reason || reason.trim().length < 5) {
    return { ok: false, reason: 'Rejection requires feedback (min 5 characters)' }
  }

  const meta = JSON.parse(pendingLog.metadata_json)
  const resolvedMeta = { ...meta, pending: false, resolved: 'rejected', resolvedAt: new Date().toISOString(), rejectionReason: reason }
  updateAuditMetadata(pendingLog.id, JSON.stringify(resolvedMeta))

  logAudit(getDb(), 'GATE_REJECTED', 'project', meta.fromStage, projectId,
    `Stage advance rejected: ${meta.fromStage} → ${meta.toStage}. Reason: ${reason}`,
    { gateId: meta.gateId, fromStage: meta.fromStage, toStage: meta.toStage, reason }
  )

  return { ok: true, fromStage: meta.fromStage, toStage: meta.toStage }
}

// ─── Send Back (backward transition) ─────────────────────────────────────

export async function sendBack(projectId, reason = '') {
  const db = getDb()
  const project = findProjectById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  if (!reason || reason.trim().length < 5) {
    return { ok: false, reason: 'Send-back requires a reason (min 5 characters)' }
  }

  // Block if tasks are currently running
  const running = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND status IN ('in_progress', 'validating', 'manual_in_progress')"
  ).get(projectId)
  if (running.count > 0) {
    return { ok: false, reason: `Cannot send back: ${running.count} task(s) still running.` }
  }

  // Cancel any non-terminal pipeline runs so they don't poison future pipeline starts
  db.prepare(
    "UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE project_id = ? AND status IN ('running', 'paused')"
  ).run(projectId)

  const currentIdx = getStageIndex(project.stage)
  const specIdx = PROJECT_STAGES.findIndex(s => s.key === 'spec')
  if (currentIdx <= specIdx) return { ok: false, reason: 'Cannot send back further — this is the earliest project stage' }

  const currentStage = project.stage
  const prevStage = PROJECT_STAGES[currentIdx - 1].key

  // Remove tasks belonging to the current stage AND every task stage past
  // it — the premise of send-back is that the work in those stages is no
  // longer valid (the spec/design is going to change). Anything earlier
  // than the current stage stays intact.
  //
  // We delete the task rows outright rather than resetting to 'queued';
  // downstream replan (e.g. spec re-run) creates fresh tasks anyway, and
  // keeping stale shells around just confuses the UI.
  const TASK_STAGE_ORDER = ['spec', 'design', 'build', 'test', 'launch']
  const taskStageIdx = TASK_STAGE_ORDER.indexOf(currentStage)
  const stagesToClear = taskStageIdx >= 0
    ? TASK_STAGE_ORDER.slice(taskStageIdx)
    : []

  const tasksToRemove = stagesToClear.length > 0
    ? db.prepare(
        `SELECT id, title, stage FROM tasks WHERE project_id = ? AND stage IN (${stagesToClear.map(() => '?').join(',')})`
      ).all(projectId, ...stagesToClear)
    : []

  for (const task of tasksToRemove) {
    // Evidence cascade must run BEFORE task_run_attempts is deleted — the
    // os_attempts linkage is via source_id = task_run_attempts.id.
    deleteEvidenceForTask(task.id)
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(task.id)
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(task.id)
    try { deleteTaskTranscripts(task.id) } catch { /* best effort */ }
    taskRepo.deleteById(task.id)
    logAudit(db, 'TASK_REMOVED', 'task', task.id, projectId,
      `${task.title}: removed by send-back (${currentStage} → ${prevStage})`,
      { stage: task.stage, reason: 'sendBack' }
    )
  }

  // ── Branch strategy: delete PS branch if one exists ───────────────────
  let gitResult = null
  const activeBranch = await findActiveStageBranch(projectId)

  if (activeBranch) {
    // New branch strategy — just delete the branch, main untouched
    gitResult = await deleteStageBranch(projectId, activeBranch)
  } else {
    // Legacy path — git reset to gate tag
    try {
      gitResult = await gitResetToGate(projectId, prevStage)
    } catch (e) {
      console.error('[Gate] gitResetToGate failed:', e.message)
      // Non-fatal — DB state is already correct
    }
  }

  // Move project stage backward
  updateProjectStage(projectId, prevStage)

  logAudit(db, 'STAGE_SENT_BACK', 'project', projectId, projectId,
    `Stage sent back: ${currentStage} -> ${prevStage}. Reason: ${reason}. Tasks removed: ${tasksToRemove.length}`,
    { fromStage: currentStage, toStage: prevStage, reason, tasksRemoved: tasksToRemove.length, stagesCleared: stagesToClear, gitResult, branchDeleted: !!activeBranch }
  )

  return { ok: true, fromStage: currentStage, toStage: prevStage, project: findProjectById(projectId) }
}

// ─── Pending Gates Query ─────────────────────────────────────────────────

export function getPendingGates() {
  const db = getDb()
  const rows = db.prepare(`
    SELECT al.id, al.project_id, al.message, al.metadata_json, al.created_at, p.name as project_name
    FROM audit_log al
    JOIN projects p ON p.id = al.project_id
    WHERE al.event_type = 'GATE_ADVANCE_REQUESTED'
    AND al.metadata_json LIKE '%"pending":true%'
    ORDER BY al.created_at ASC
  `).all()

  return rows.map(r => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    message: r.message,
    createdAt: r.created_at,
    ...JSON.parse(r.metadata_json),
  }))
}

// ─── Gate History ────────────────────────────────────────────────────────

export function getGateHistory(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM audit_log
    WHERE project_id = ? AND event_type IN ('GATE_ADVANCE_REQUESTED', 'GATE_APPROVED', 'GATE_REJECTED')
    ORDER BY created_at ASC
  `).all(projectId).map(r => ({
    ...r,
    metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
  }))
}

// ─── Helpers ────────────────────────────────────────────────────────────


// Direct advance — skips request/approve workflow. Used when CEO approves inline.
export async function directAdvance(projectId, notes = '') {
  const project = findProjectById(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  const validation = validateAdvancement(projectId)
  if (!validation.nextStage) return { ok: false, reason: 'No next stage available' }

  const fromStage = validation.currentStage
  const toStage = validation.nextStage

  // ── Branch strategy: merge PS branch if one exists ──────────────────────
  const { mergeResult, pushResult } = await mergeAndAdvanceStage({ projectId, fromStage })
  if (mergeResult && !mergeResult.ok) {
    console.error(`[Gate] Branch merge failed on directAdvance: ${mergeResult.error}`)
    // Non-fatal for direct advance — continue anyway
  }

  // Conditional advance: if a concurrent caller already flipped the stage
  // (e.g., orchestrator auto-advance vs. harness directAdvance racing on the
  // same deliverable approval), UPDATE matches zero rows and we bail before
  // logging GATE_APPROVED or firing afterStageAdvance.
  if (!updateStageIfMatches(projectId, fromStage, toStage)) {
    return { ok: false, reason: 'Stage changed concurrently — another caller advanced this gate', raced: true }
  }

  logAudit(getDb(), 'GATE_APPROVED', 'project', projectId, projectId,
    `Stage advanced (direct): ${fromStage} -> ${toStage}`,
    {
      fromStage, toStage, notes: notes || undefined, direct: true,
      mergeResult: mergeResult ? { ok: mergeResult.ok, hash: mergeResult.hash } : undefined,
      pushResult: pushResult ? { ok: pushResult.ok } : undefined,
    }
  )

  afterStageAdvance({ projectId, fromStage, toStage })

  return { ok: true, fromStage, toStage }
}
