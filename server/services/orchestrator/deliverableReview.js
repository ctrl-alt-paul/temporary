/**
 * reviewDeliverable — state machine for CEO or Dex acting on a pending
 * deliverable. On approve: flips task to done, logs TASK_COMPLETED, runs
 * post-approval hooks (spec task-plan parse, assessment project-meta
 * parse, spec disk save) and auto-advances the stage when all stage
 * tasks are done and authority permits.
 *
 * Known issues affecting this module are tracked in docs/audit/open-issues.md.
 * In particular concern #03 (auto-advance overlap) and concern #04 (QA
 * routing skipped) both live here — follow-up slices will consolidate.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/deliverableReview
 */
import { getDb } from '../../db/sqlite.js'
import { readFileSync } from 'fs'
import { join } from 'path'
import { logAudit } from '../../utils/audit.js'
import { resolveApproval } from '../stageSettingsService.js'
import { directAdvance } from '../gateService.js'
import * as authorityService from '../dex/authorityService.js'
import { resolveProjectPath, saveDeliverableAsDoc, updateProjectIndex } from '../projectService.js'
import { parseTaskPlan, createTasksFromPlan, parseProjectMeta, applyProjectMeta } from '../planService.js'
import { ValidationError } from '../../utils/errors.js'
import { getDeliverable } from './getters.js'

export function reviewDeliverable(id, decision, notes = '', opts = {}) {
  const db = getDb()
  const valid = ['approved', 'rejected', 'revision_requested']
  if (!valid.includes(decision)) throw new ValidationError(`Invalid decision: ${decision}`)

  // Idempotency guard: if the deliverable already has the target decision,
  // short-circuit before doing ANY of the heavy side effects (task-plan
  // parse, task status flip, TASK_COMPLETED audit, gate advance). Gloworm
  // 2.3: CEO clicked approve AND the heartbeat auto-approved the same
  // deliverable 10s later. The duplicate call re-parsed the spec, cleared
  // + recreated all 7 downstream tasks, and advanced the gate a SECOND
  // step (spec→design→build) on a single spec approval. The second advance
  // was driven by project.stage being already 'design' at the moment the
  // second call ran. Make the whole function a no-op on repeat.
  const existing = db.prepare('SELECT status, task_id, project_id FROM task_deliverables WHERE id = ?').get(id)
  if (existing?.status === decision) {
    console.log(`[Orchestrator] reviewDeliverable: deliverable ${id} already ${decision} — no-op`)
    return getDeliverable(id)
  }

  db.prepare(`
    UPDATE task_deliverables SET status = ?, ceo_notes = ?, reviewed_at = datetime('now')
    WHERE id = ?
  `).run(decision, notes || null, id)

  const del = db.prepare('SELECT task_id, project_id FROM task_deliverables WHERE id = ?').get(id)
  // Pull task title + stage once so every audit in this function can include
  // them in metadata. Notification templates use these to render real
  // labels instead of the UUID/empty-title fallback from the Gloworm test.
  const taskMeta = del ? (db.prepare('SELECT title, stage FROM tasks WHERE id = ?').get(del.task_id) || {}) : {}
  if (del) {
    if (decision === 'approved') {
      db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(del.task_id)

      // Log task completion so heartbeat detects it and can resume pipeline
      logAudit(db, 'TASK_COMPLETED', 'task', del.task_id, del.project_id,
        `Task completed (deliverable approved)`,
        {
          deliverable_id: id,
          approved_by: opts.approvedBy ?? 'ceo',
          task_title: opts.taskTitle ?? taskMeta.title ?? null,
          stage: opts.stage ?? taskMeta.stage ?? null,
        }
      )

      // L5 — if this task has pending QA-fix children (qa_fix_of = task.id
      // AND no work_queue row yet), the CEO's approval here is the implicit
      // "proceed with round 2" signal. Materialise the fix + re-test tasks
      // so the scheduler can dispatch them. Non-QA approvals yield 0 here
      // and the block is a no-op.
      const pendingFixCount = db.prepare(
        `SELECT COUNT(*) AS n FROM tasks t
          WHERE t.qa_fix_of = ?
            AND t.status = 'queued'
            AND NOT EXISTS (
              SELECT 1 FROM work_queue wq
               WHERE wq.task_id = t.id
                 AND wq.status NOT IN ('cancelled','failed')
            )`,
      ).get(del.task_id)?.n || 0
      if (pendingFixCount > 0) {
        // reviewDeliverable is sync; fire-and-forget via dynamic import + .then,
        // matching the directAdvance pattern later in this file. Errors are
        // logged but never bubble up — the deliverable approval must not fail
        // on a materialisation error.
        import('../qaBugRoutingService.js')
          .then(m => m.materialiseQaFixes(del.project_id, del.task_id))
          .then(mat => {
            console.log(`[Orchestrator] QA fix materialisation on approval: materialised=${mat.materialised} cleaned=${mat.cleaned || 0} reason=${mat.reason || 'ok'}`)
          })
          .catch(err => {
            console.error(`[Orchestrator] materialiseQaFixes threw on approval:`, err.message)
          })
      }

      // If this is a spec-stage deliverable, parse and create tasks from the task plan
      const task = db.prepare('SELECT stage, department_id, task_type FROM tasks WHERE id = ?').get(del.task_id)
      if (task && task.stage === 'spec' && task.department_id === 'product') {
        let taskPlan = null
        // Primary: read docs/spec.md from disk (agents write deliverables to files)
        const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id)
        if (project?.path) {
          const specPath = join(resolveProjectPath(project.path), 'docs', 'spec.md')
          try {
            const specContent = readFileSync(specPath, 'utf8')
            taskPlan = parseTaskPlan(specContent)
          } catch { /* file may not exist */ }
        }
        // Fallback: try deliverable content in DB (legacy or if agent wrote inline)
        if (!taskPlan) {
          const fullDel = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
          if (fullDel?.content) {
            taskPlan = parseTaskPlan(fullDel.content)
          }
        }
        if (taskPlan) {
          const result = createTasksFromPlan(del.project_id, taskPlan)
          logAudit(db, 'TASK_PLAN_PARSED', 'project', del.project_id, del.project_id,
            `Parsed task plan from spec: ${result.created.length} tasks created`,
            { created: result.created.length, warnings: result.warnings }
          )
        }
      }

      // If this is an assessment task, extract PROJECT_META and update project record
      if (task && task.task_type === 'assessment') {
        let meta = null
        // Try reading from docs/architecture/CURRENT.md first
        const assessProject = db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id)
        if (assessProject?.path) {
          try {
            const archPath = join(resolveProjectPath(assessProject.path), 'docs', 'architecture', 'CURRENT.md')
            const archContent = readFileSync(archPath, 'utf8')
            meta = parseProjectMeta(archContent)
          } catch { /* file may not exist */ }
        }
        // Fallback: try deliverable content
        if (!meta) {
          const assessDel = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
          if (assessDel?.content) meta = parseProjectMeta(assessDel.content)
        }
        if (meta) {
          applyProjectMeta(del.project_id, meta)
          logAudit(db, 'PROJECT_META_APPLIED', 'project', del.project_id, del.project_id,
            `Assessment metadata applied: ${meta.tech_stack?.join(', ') || 'no tech stack'}`,
            { meta }
          )
        }
      }

      // Save spec from DB only if agent wrote inline (new agents write to disk directly)
      const fullDelForDoc = db.prepare('SELECT content FROM task_deliverables WHERE id = ?').get(id)
      if (fullDelForDoc?.content && task) {
        if (task.stage === 'spec') {
          // Only save from DB if agent did NOT write the full spec to disk
          const project = del.project_id ? db.prepare('SELECT path FROM projects WHERE id = ?').get(del.project_id) : null
          let diskSpecExists = false
          if (project?.path) {
            try {
              const specPath = join(resolveProjectPath(project.path), 'docs', 'spec.md')
              const diskContent = readFileSync(specPath, 'utf8')
              // If disk file is larger than DB content, agent wrote the real spec — do NOT overwrite
              diskSpecExists = diskContent.length > fullDelForDoc.content.length
            } catch { /* file does not exist */ }
          }
          if (!diskSpecExists) {
            saveDeliverableAsDoc(del.project_id, 'spec.md', fullDelForDoc.content)
          }
        }
        // Design files are written directly by the agent — no need to save from response
      }
    } else if (decision === 'rejected' || decision === 'revision_requested') {
      db.prepare("UPDATE tasks SET status = 'queued', updated_at = datetime('now') WHERE id = ?").run(del.task_id)
      // Delete deliverable so task can be re-run
      db.prepare('DELETE FROM task_deliverables WHERE id = ?').run(id)

      // L5 — cascade-cancel orphan QA-generated tasks when CEO rejects a
      // QA deliverable. Without this, rejecting a QA deliverable leaves
      // fix tasks (matched by qa_fix_of) AND the re-test task (matched by
      // qa_round = parent.qa_round + 1, department_id='qa', same project)
      // behind, which would mix with a fresh set if QA re-runs and finds
      // different bugs.
      const parentTask = db.prepare(
        "SELECT qa_round, project_id FROM tasks WHERE id = ?",
      ).get(del.task_id) || {}
      const nextRound = (parentTask.qa_round || 1) + 1

      const skippedFixes = db.prepare(
        `UPDATE tasks SET status = 'skipped', updated_at = datetime('now')
          WHERE qa_fix_of = ? AND status = 'queued'`,
      ).run(del.task_id)
      const skippedRetest = db.prepare(
        `UPDATE tasks SET status = 'skipped', updated_at = datetime('now')
          WHERE project_id = ?
            AND department_id = 'qa'
            AND qa_round = ?
            AND status = 'queued'`,
      ).run(parentTask.project_id, nextRound)

      const totalSkipped = skippedFixes.changes + skippedRetest.changes
      if (totalSkipped > 0) {
        logAudit(db, 'QA_FIX_TASKS_CANCELLED', 'task', del.task_id, del.project_id,
          `Cancelled ${skippedFixes.changes} fix task(s) + ${skippedRetest.changes} re-test task(s) after QA deliverable was ${decision}`,
          {
            cancelled_fix_count: skippedFixes.changes,
            cancelled_retest_count: skippedRetest.changes,
            trigger: 'qa_deliverable_rejected',
            decision,
          })
      }
    }

    logAudit(db, `DELIVERABLE_${decision.toUpperCase()}`, 'task_deliverable', id, del.project_id,
      `Deliverable ${decision}: ${notes || 'no notes'}`,
      {
        task_id: del.task_id,
        task_title: opts.taskTitle ?? taskMeta.title ?? null,
        stage: opts.stage ?? taskMeta.stage ?? null,
        decision,
        notes,
        approved_by: opts.approvedBy ?? 'ceo',
        auto_approved: opts.autoApproved === true,
      },
    )

    // Auto-advance the project stage when CEO (or Dex) approves the final
    // task in a stage. Previously this only ran inside the pipeline's
    // captureDeliverable path (i.e. when stage approval_mode='auto'), so a
    // CEO manually approving the last task of a spec stage left the project
    // stuck in spec — Gloworm 2.1 retest hit exactly that. QA stage is
    // excluded because processQaCompletion owns that transition.
    //
    // Guard (Gloworm 2.3): we ONLY advance when the task's stage matches the
    // project's current stage. Otherwise a late approval of a spec task
    // after the project had already progressed would re-trigger
    // directAdvance, which reads project.stage and moves to the NEXT stage —
    // not correct. The symptom on Gloworm 2.3 was spec→design→build in two
    // steps from a single spec approval (coupled with the idempotency bug
    // now also fixed above).
    if (decision === 'approved' && taskMeta.stage && taskMeta.stage !== 'test') {
      try {
        const project = db.prepare('SELECT stage FROM projects WHERE id = ?').get(del.project_id)
        if (project?.stage !== taskMeta.stage) {
          console.log(`[Orchestrator] Auto-advance skipped: task stage "${taskMeta.stage}" ≠ project stage "${project?.stage}" — not advancing.`)
        } else {
          const stageTasks = db.prepare(
            'SELECT status FROM tasks WHERE project_id = ? AND stage = ?'
          ).all(del.project_id, taskMeta.stage)
          const allDone = stageTasks.length > 0 && stageTasks.every(t => t.status === 'done')
          if (allDone) {
            // Gate advance authority — CEO-approved deliverable → advance
            // only when stage is auto OR authority grants approve_gate.
            const gateAuth = authorityService.resolve({
              action: 'approve_gate', projectId: del.project_id, role: 'dex',
            })
            const gateAllowed = resolveApproval({ projectId: del.project_id, stage: taskMeta.stage }).decision === 'auto' || gateAuth.resolution === 'auto'
            if (!gateAllowed) {
              console.log(`[Orchestrator] Review-path auto-advance skipped: approve_gate authority=${gateAuth.resolution}`)
            } else {
              directAdvance(del.project_id, `Auto-advanced: all ${taskMeta.stage} tasks complete`)
                .then(advResult => {
                  if (advResult?.ok) {
                    updateProjectIndex(del.project_id)
                    logAudit(db, 'AUTO_ADVANCED', 'project', del.project_id, del.project_id,
                      `Stage auto-advanced: ${advResult.fromStage} -> ${advResult.toStage}`,
                      { fromStage: advResult.fromStage, toStage: advResult.toStage, trigger: 'deliverable_approved', authority: gateAuth.matched_via }
                    )
                  }
                })
                .catch(e => console.error('[Orchestrator] Auto-advance on review failed:', e.message))
            }
          }
        }
      } catch (e) {
        console.error('[Orchestrator] Auto-advance check failed:', e.message)
      }
    }
  }

  return decision === 'rejected' || decision === 'revision_requested' ? null : getDeliverable(id)
}
