// Audit-event handlers fired by fastTick on each new event. Encapsulates:
//   - emitHeartbeatNote: write a note to memory + dex_session chat.
//     CONCERN #005 STOP-GAP: in-memory 10s dedup keyed on a caller-supplied
//     string so the same (project, event, entity) combo can't log twice in
//     quick succession. Full consolidation (delete this path, route all chat
//     through notificationDispatcher.deliverChat) is tracked separately.
//   - invokeForProject: toolbelt wrapper honouring project autonomy mode.
//   - handleEvent: the big switch over TASK_FAILED / TASK_COMPLETED /
//     TASK_VALIDATION_PASSED / GATE_ADVANCE_REQUESTED / DELIVERABLE_CREATED.
//   - project / task query helpers used by the handlers.

import { getDb } from '../../../db/sqlite.js'
import * as stageSettings from '../../stageSettingsService.js'

// ─── #005 stop-gap: dedup window ───────────────────────────────────────────

const EMIT_DEDUP_TTL_MS = 10_000
const recentEmits = new Map() // dedupKey -> lastEmitMs

/**
 * Write a heartbeat note to the project's memory + Dex HQ session chat.
 * Optional dedupKey suppresses repeat writes within EMIT_DEDUP_TTL_MS
 * (concern #005 stop-gap). Pass null for "always fire".
 */
export function emitHeartbeatNote(projectId, message, dedupKey = null) {
  if (dedupKey) {
    const last = recentEmits.get(dedupKey)
    const now = Date.now()
    if (last && now - last < EMIT_DEDUP_TTL_MS) return
    recentEmits.set(dedupKey, now)
    if (recentEmits.size > 500) {
      // Keep the map from growing unbounded under sustained load.
      const cutoff = now - EMIT_DEDUP_TTL_MS * 10
      for (const [k, t] of recentEmits) if (t < cutoff) recentEmits.delete(k)
    }
  }

  // Write memory note
  try {
    import('../memoryService.js').then(m => {
      if (projectId) m.appendProjectNote({ project_id: projectId, body: `[heartbeat] ${message}` })
    }).catch(() => {})
  } catch { /* non-fatal */ }

  // Write system message to the relevant dex_session so it appears inline in chat
  try {
    import('../sessionService.js').then(svc => {
      const sessions = svc.listSessions(projectId ? { project_id: projectId } : {})
      const target = sessions.find(s => s.type === (projectId ? 'project' : 'global') && !s.archived)
      if (target) {
        svc.addMessage(target.id, { role: 'system', body: message })
      }
    }).catch(() => {})
  } catch { /* non-fatal */ }
}

/** Test-only reset of the dedup map so tests starting fresh see predictable state. */
export function __resetEmitDedupForTest() {
  recentEmits.clear()
}

// ─── Toolbelt wrapper ──────────────────────────────────────────────────────

/**
 * Invoke a toolbelt tool on behalf of Dex for a project, respecting its mode.
 * In supervised mode, danger-zone tools queue approvals. In autonomous, they execute.
 */
export async function invokeForProject(projectId, mode, tool, input) {
  try {
    const { invoke } = await import('../toolbelt.js')
    const result = await invoke(tool, input, {
      actor: 'dex',
      mode,
      projectId,
    })
    if (result.ok) {
      console.log(`[Heartbeat] ${tool} succeeded for project ${projectId}`)
    } else if (result.reason === 'danger_zone') {
      console.log(`[Heartbeat] ${tool} queued approval ${result.queued_approval_id} for project ${projectId}`)
    } else {
      console.warn(`[Heartbeat] ${tool} failed for ${projectId}: ${result.error}`)
    }
    return result
  } catch (err) {
    console.error(`[Heartbeat] ${tool} threw for ${projectId}:`, err.message)
    return { ok: false, error: err.message }
  }
}

// ─── Project / task query helpers ──────────────────────────────────────────

/** Get a project's autonomy mode. */
export function getProjectMode(projectId) {
  try {
    const row = getDb().prepare('SELECT dex_autonomy_mode FROM projects WHERE id = ?').get(projectId)
    return row?.dex_autonomy_mode || 'manual'
  } catch { return 'manual' }
}

function isPipelinePaused(projectId) {
  try {
    const row = getDb().prepare(
      "SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'paused' LIMIT 1",
    ).get(projectId)
    return !!row
  } catch { return false }
}

function getCurrentStage(projectId) {
  try {
    const row = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
    return row?.stage || null
  } catch { return null }
}

function checkAllStageTasksDone(projectId) {
  try {
    const project = getDb().prepare('SELECT stage FROM projects WHERE id = ?').get(projectId)
    if (!project?.stage) return false
    const tasks = getDb().prepare(
      'SELECT status FROM tasks WHERE project_id = ? AND stage = ?',
    ).all(projectId, project.stage)
    if (tasks.length === 0) return false
    return tasks.every(t => t.status === 'done' || t.status === 'skipped')
  } catch { return false }
}

/** Count how many times a task has been retried (attempts > 1). */
function getRetryCount(taskId) {
  try {
    const row = getDb().prepare(
      "SELECT COUNT(*) as n FROM audit_log WHERE entity_id = ? AND tool_name = 'retry_task_with_prompt'",
    ).get(taskId)
    return row?.n || 0
  } catch { return 0 }
}

/**
 * Phase E §08 §6 (Gloworm update) — look up the effective approval decision
 * for a task's stage. `force_manual` always blocks auto-approval.
 */
function resolveTaskStageApproval(projectId, taskId) {
  try {
    const db = getDb()
    const task = db.prepare('SELECT stage FROM tasks WHERE id = ?').get(taskId)
    const stage = task?.stage || null
    if (!stage) return { decision: 'auto', reason: 'no_task_stage' }
    return stageSettings.resolveStageApproval({ projectId, stage })
  } catch (err) {
    console.warn('[Heartbeat] resolveTaskStageApproval failed:', err.message)
    return { decision: 'auto', reason: 'resolver_error' }
  }
}

function safeJson(s) { if (!s) return null; try { return JSON.parse(s) } catch { return null } }

// ─── Event router ──────────────────────────────────────────────────────────

export async function handleEvent(evt) {
  const projectId = evt.project_id
  if (!projectId) return

  const mode = getProjectMode(projectId)
  const isActive = mode === 'supervised' || mode === 'autonomous' || mode === 'continuous'

  switch (evt.event_type) {
    case 'TASK_FAILED':
    case 'TASK_STATUS_CHANGED': {
      const meta = safeJson(evt.metadata_json)
      if (meta?.to === 'blocked' || evt.event_type === 'TASK_FAILED') {
        emitHeartbeatNote(
          projectId,
          `Task failed: ${evt.message}`,
          `${projectId}:TASK_FAILED:${evt.entity_id}`,
        )

        // Auto-retry once if project is in active mode
        if (isActive && evt.entity_id) {
          const retryCount = getRetryCount(evt.entity_id)
          if (retryCount < 1) {
            console.log(`[Heartbeat] Auto-retrying failed task ${evt.entity_id} (${mode} mode)`)
            await invokeForProject(projectId, mode, 'retry_task_with_prompt', {
              id: evt.entity_id,
              prompt_suffix: 'Previous attempt failed. Review the error and try a different approach.',
            })
          } else {
            emitHeartbeatNote(
              projectId,
              `Task ${evt.entity_id} failed ${retryCount + 1} times — escalating`,
              `${projectId}:TASK_FAILED_ESCALATE:${evt.entity_id}`,
            )
            // NOTE: dispatcher exports `process`, not `dispatch` — this call
            // silently fails today (caught by try/catch). Preserved as-is to
            // match pre-slice-L2 behaviour; tracked as open-issues #011.
            try {
              const dispatcher = await import('../../notificationDispatcher.js')
              dispatcher.dispatch('TASK_FAILED', {
                project_id: projectId, entity_type: 'task', entity_id: evt.entity_id,
                title: `Task failed ${retryCount + 1} times`, body: evt.message,
              })
            } catch { /* */ }
          }
        }
      }
      break
    }

    case 'TASK_COMPLETED':
    case 'TASK_VALIDATION_PASSED': {
      emitHeartbeatNote(
        projectId,
        `Task completed: ${evt.message}`,
        `${projectId}:TASK_COMPLETED:${evt.entity_id}`,
      )

      if (isActive) {
        const paused = isPipelinePaused(projectId)
        const allDone = checkAllStageTasksDone(projectId)

        if (paused) {
          console.log(`[Heartbeat] Pipeline paused + task done for ${projectId} — resuming (${mode})`)
          emitHeartbeatNote(
            projectId,
            'Resuming pipeline after deliverable approval',
            `${projectId}:PIPELINE_RESUME:${evt.entity_id}`,
          )
          await invokeForProject(projectId, mode, 'start_pipeline', {
            project_id: projectId,
            from_stage: getCurrentStage(projectId),
          })
        } else if (allDone) {
          // Tool is registered as `approve_gate`, not `advance_gate`;
          // latter was historical but never made it into the registry.
          console.log(`[Heartbeat] All stage tasks done for ${projectId} — attempting gate advance (${mode})`)
          await invokeForProject(projectId, mode, 'approve_gate', { project_id: projectId })
        }
      }
      break
    }

    case 'GATE_ADVANCE_REQUESTED': {
      emitHeartbeatNote(
        projectId,
        `Gate advance requested: ${evt.message}`,
        `${projectId}:GATE_ADVANCE:${evt.entity_id}`,
      )
      break
    }

    case 'DELIVERABLE_CREATED': {
      const meta = safeJson(evt.metadata_json)
      const deliverableId = evt.entity_id
      const taskId = meta?.task_id

      emitHeartbeatNote(
        projectId,
        `Deliverable ready for review: ${evt.message}`,
        `${projectId}:DELIVERABLE_CREATED:${deliverableId}`,
      )

      if (!isActive || !deliverableId) break

      if (mode === 'autonomous' || mode === 'continuous') {
        // §08 §6: three-state stage approval_mode.
        //   auto         → always auto-approve
        //   manual       → queue CEO approval
        //   force_manual → always queue CEO
        const stageApproval = taskId
          ? resolveTaskStageApproval(projectId, taskId)
          : { decision: 'auto', reason: 'no_task' }
        if (stageApproval.decision !== 'auto') {
          console.log(`[Heartbeat] Stage approval_mode blocks auto-approve (${stageApproval.reason}) — queueing CEO approval for deliverable ${deliverableId}`)
          // NOTE: silent no-op today — dispatcher exports `process`, not `dispatch`.
          // Preserved as-is to match pre-slice-L2 behaviour; see open-issues #011.
          try {
            const dispatcher = await import('../../notificationDispatcher.js')
            dispatcher.dispatch('DELIVERABLE_CREATED', {
              project_id: projectId,
              entity_type: 'task_deliverable',
              entity_id: deliverableId,
              title: 'Deliverable needs your review',
              body: evt.message || `Stage set to manual approval — CEO review required`,
            })
          } catch { /* non-fatal */ }
          break
        }

        console.log(`[Heartbeat] Auto-approving deliverable ${deliverableId} for task ${taskId} (${mode}, ${stageApproval.reason})`)
        // review_deliverable's validator requires decision='approved' (past tense).
        const result = await invokeForProject(projectId, mode, 'review_deliverable', {
          id: deliverableId,
          decision: 'approved',
          notes: `Auto-approved by Dex (${mode} mode)`,
        })
        if (result.ok) {
          emitHeartbeatNote(
            projectId,
            `Deliverable auto-approved — task marked done`,
            `${projectId}:DELIVERABLE_AUTO_APPROVED:${deliverableId}`,
          )
        } else {
          emitHeartbeatNote(
            projectId,
            `Deliverable auto-approve failed: ${result.error}`,
            `${projectId}:DELIVERABLE_AUTO_APPROVE_FAILED:${deliverableId}`,
          )
        }
      } else if (mode === 'supervised') {
        // Supervised: notify CEO that a deliverable needs review.
        // NOTE: silent no-op today — dispatcher exports `process`, not `dispatch`.
        // Preserved as-is to match pre-slice-L2 behaviour; see open-issues #011.
        console.log(`[Heartbeat] Deliverable ${deliverableId} needs CEO review (supervised)`)
        try {
          const dispatcher = await import('../../notificationDispatcher.js')
          dispatcher.dispatch('DELIVERABLE_CREATED', {
            project_id: projectId,
            entity_type: 'task_deliverable',
            entity_id: deliverableId,
            title: 'Deliverable needs your review',
            body: evt.message || `A task deliverable is ready for approval`,
          })
        } catch { /* non-fatal */ }
      }
      break
    }
  }
}
