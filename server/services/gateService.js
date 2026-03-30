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
import { PROJECT_STAGES, gitCommitGate, gitResetToGate, getProject, resolveProjectPath } from './projectService.js'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(execChild)
import { mergeStageBranch, deleteStageBranch, findActiveStageBranch, pushToGithub, pushTag } from './githubService.js'
import { deleteTaskTranscripts } from './cliEngineService.js'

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
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found', nextStage: null }

  const nextStage = getNextStage(project.stage)
  if (!nextStage) return { ok: false, reason: 'Already at final stage', nextStage: null }

  const gateKey = getGateKey(project.stage, nextStage)
  const gateDef = GATE_DEFINITIONS[gateKey]

  // Check for pending advancement
  const pending = db.prepare(
    "SELECT id FROM audit_log WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED' AND metadata_json LIKE '%\"pending\":true%' LIMIT 1"
  ).get(projectId)
  if (pending) return { ok: false, reason: 'Advancement already pending', nextStage }

  // Stage-specific validation
  const tasks = db.prepare('SELECT * FROM tasks WHERE project_id = ? AND stage = ?').all(projectId, project.stage)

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

// ─── Request Advancement ─────────────────────────────────────────────────

export function requestAdvancement(projectId, options = {}) {
  const db = getDb()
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
  logAudit(db, 'GATE_ADVANCE_REQUESTED', 'project', projectId, projectId,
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
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  // Find pending gate request
  const pendingLog = db.prepare(`
    SELECT id, metadata_json FROM audit_log
    WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED'
    AND metadata_json LIKE '%"pending":true%'
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId)

  if (!pendingLog) return { ok: false, reason: 'No pending advancement request' }

  const meta = JSON.parse(pendingLog.metadata_json)
  const { fromStage, toStage, gateId } = meta

  // ── Branch strategy: merge PS branch into main ──────────────────────────
  let mergeResult = null
  let pushResult = null
  const activeBranch = await findActiveStageBranch(projectId)

  if (activeBranch) {
    // New branch strategy — squash merge
    const taskCount = db.prepare(
      "SELECT COUNT(*) as c FROM tasks WHERE project_id = ? AND stage = ? AND status = 'done'"
    ).get(projectId, fromStage)?.c || 0

    mergeResult = await mergeStageBranch(projectId, activeBranch, fromStage, taskCount)
    if (!mergeResult.ok) {
      return { ok: false, reason: `Branch merge failed: ${mergeResult.error}` }
    }

    // Tag this point for send-back capability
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
        const proj = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
        const cwd = resolveProjectPath(proj?.path)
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

  // Mark pending as resolved
  const resolvedMeta = { ...meta, pending: false, resolved: 'approved', resolvedAt: new Date().toISOString(), notes }
  db.prepare('UPDATE audit_log SET metadata_json = ? WHERE id = ?').run(JSON.stringify(resolvedMeta), pendingLog.id)

  // Advance project stage
  db.prepare("UPDATE projects SET stage = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").run(toStage, projectId)

  // Auto-create README update task at build→test and launch→maintain gates
  if (fromStage === 'build' || fromStage === 'launch') {
    try {
      const { randomUUID: uuid } = await import('crypto')
      const readmeTaskId = uuid()
      db.prepare(`
        INSERT INTO tasks (id, project_id, department_id, title, description, stage, status,
          priority, task_type, sort_order, created_at, updated_at)
        VALUES (?, ?, 'engineering', 'Update README',
          'Regenerate README.md to reflect current project state after ${fromStage} stage completion.',
          ?, 'queued', 'low', 'readme', 999, datetime('now'), datetime('now'))
      `).run(readmeTaskId, projectId, toStage)
      console.log(`[Gate] Auto-created README task for ${toStage} stage`)
    } catch (e) {
      console.warn('[Gate] README task creation failed:', e.message)
    }
  }

  logAudit(db, 'GATE_APPROVED', 'project', projectId, projectId,
    `Stage advanced: ${fromStage} → ${toStage}`,
    {
      gateId, fromStage, toStage, notes: notes || undefined,
      mergeResult: mergeResult ? { ok: mergeResult.ok, hash: mergeResult.hash } : undefined,
      pushResult: pushResult ? { ok: pushResult.ok, pending: pushResult.pending } : undefined,
    }
  )

  return { ok: true, fromStage, toStage, project: db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) }
}

// ─── Reject Advancement ──────────────────────────────────────────────────

export function rejectAdvancement(projectId, reason = '') {
  const db = getDb()

  const pendingLog = db.prepare(`
    SELECT id, metadata_json FROM audit_log
    WHERE project_id = ? AND event_type = 'GATE_ADVANCE_REQUESTED'
    AND metadata_json LIKE '%"pending":true%'
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId)

  if (!pendingLog) return { ok: false, reason: 'No pending advancement request' }

  if (!reason || reason.trim().length < 5) {
    return { ok: false, reason: 'Rejection requires feedback (min 5 characters)' }
  }

  const meta = JSON.parse(pendingLog.metadata_json)
  const resolvedMeta = { ...meta, pending: false, resolved: 'rejected', resolvedAt: new Date().toISOString(), rejectionReason: reason }
  db.prepare('UPDATE audit_log SET metadata_json = ? WHERE id = ?').run(JSON.stringify(resolvedMeta), pendingLog.id)

  logAudit(db, 'GATE_REJECTED', 'project', meta.fromStage, projectId,
    `Stage advance rejected: ${meta.fromStage} → ${meta.toStage}. Reason: ${reason}`,
    { gateId: meta.gateId, fromStage: meta.fromStage, toStage: meta.toStage, reason }
  )

  return { ok: true, fromStage: meta.fromStage, toStage: meta.toStage }
}

// ─── Send Back (backward transition) ─────────────────────────────────────

export async function sendBack(projectId, reason = '') {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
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

  // Reset tasks in the current stage: delete deliverables, reset to queued
  const currentStageTasks = db.prepare(
    'SELECT id FROM tasks WHERE project_id = ? AND stage = ?'
  ).all(projectId, currentStage)

  for (const task of currentStageTasks) {
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(task.id)
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(task.id)
    try { deleteTaskTranscripts(task.id) } catch { /* best effort */ }
    // Full reset — session keys now use random UUIDs, so validation_attempts can safely reset
    db.prepare(
      "UPDATE tasks SET status = 'queued', engine_override = CASE WHEN engine_override = 'manual' THEN NULL ELSE engine_override END, completed_at = NULL, validation_attempts = 0, updated_at = datetime('now') WHERE id = ?"
    ).run(task.id)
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
  db.prepare("UPDATE projects SET stage = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").run(prevStage, projectId)

  logAudit(db, 'STAGE_SENT_BACK', 'project', projectId, projectId,
    `Stage sent back: ${currentStage} -> ${prevStage}. Reason: ${reason}. Tasks reset: ${currentStageTasks.length}`,
    { fromStage: currentStage, toStage: prevStage, reason, tasksReset: currentStageTasks.length, gitResult, branchDeleted: !!activeBranch }
  )

  return { ok: true, fromStage: currentStage, toStage: prevStage, project: db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) }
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

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}

// Direct advance — skips request/approve workflow. Used when CEO approves inline.
export async function directAdvance(projectId, notes = '') {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { ok: false, reason: 'Project not found' }

  const validation = validateAdvancement(projectId)
  if (!validation.nextStage) return { ok: false, reason: 'No next stage available' }

  const fromStage = validation.currentStage
  const toStage = validation.nextStage

  // ── Branch strategy: merge PS branch if one exists ──────────────────────
  let mergeResult = null
  let pushResult = null
  const activeBranch = await findActiveStageBranch(projectId)

  if (activeBranch) {
    const taskCount = db.prepare(
      "SELECT COUNT(*) as c FROM tasks WHERE project_id = ? AND stage = ? AND status = 'done'"
    ).get(projectId, fromStage)?.c || 0

    mergeResult = await mergeStageBranch(projectId, activeBranch, fromStage, taskCount)
    if (!mergeResult.ok) {
      console.error(`[Gate] Branch merge failed on directAdvance: ${mergeResult.error}`)
      // Non-fatal for direct advance — continue anyway
    }

    // Tag for send-back
    try {
      await gitCommitGate(projectId, fromStage)
    } catch (e) {
      console.error('[Gate] gitCommitGate after merge failed:', e.message)
    }

    // Push to GitHub (non-blocking)
    pushResult = await pushToGithub(projectId)

    // Tag v1.0 on launch stage completion
    if (fromStage === 'launch') {
      try {
        const proj = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId)
        const cwd = resolveProjectPath(proj?.path)
        if (cwd) {
          await execAsync('git tag -f v1.0', { cwd, timeout: 5000 })
          await pushTag(projectId, 'v1.0')
        }
      } catch (e) {
        console.warn('[Gate] v1.0 tag failed:', e.message)
      }
    }
  } else {
    // Legacy path: git commit + tag
    try {
      await gitCommitGate(projectId, fromStage)
    } catch (e) {
      console.error('[Gate] gitCommitGate failed:', e.message)
    }
  }

  // Advance project stage
  db.prepare("UPDATE projects SET stage = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").run(toStage, projectId)

  logAudit(db, 'GATE_APPROVED', 'project', projectId, projectId,
    `Stage advanced (direct): ${fromStage} -> ${toStage}`,
    {
      fromStage, toStage, notes: notes || undefined, direct: true,
      mergeResult: mergeResult ? { ok: mergeResult.ok, hash: mergeResult.hash } : undefined,
      pushResult: pushResult ? { ok: pushResult.ok } : undefined,
    }
  )

  return { ok: true, fromStage, toStage }
}
