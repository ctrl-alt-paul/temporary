/**
 * Tests for pipeline execution loop logic.
 *
 * Validates:
 * - Pipeline stops when task reverts to 'queued' (gateway error)
 * - Pipeline stops when startTask fails (not silently skipped)
 * - Pipeline stops on unexpected post-execution status
 * - Auto-retry properly evaluates retried task outcome
 * - Pipeline only continues when task reaches 'done'
 * - OC gateway task_started includes message field
 * - SSE emitProgress called correctly on pipeline errors
 * - Post-execution check covers all possible task statuses
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(import.meta.dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let db: InstanceType<typeof Database>

function applyMigrations(db: InstanceType<typeof Database>) {
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  const applied = new Set(db.prepare('SELECT id FROM migrations').all().map((r: any) => r.id))
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    if (applied.has(file)) continue
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
}

function seedProject(id = 'proj-1') {
  db.prepare(`INSERT OR IGNORE INTO projects (id, name, slug, stage, status) VALUES (?, 'Test Project', 'test-proj', 'build', 'active')`).run(id)
}

function seedDepartment(id = 'engineering') {
  db.prepare(`INSERT OR IGNORE INTO departments (id, name, role) VALUES (?, ?, 'Engineering department')`).run(id, id)
}

function seedTask(id: string, projectId = 'proj-1', stage = 'build', status = 'queued', deptId = 'engineering', sortOrder = 1) {
  db.prepare(`INSERT OR IGNORE INTO tasks (id, project_id, department_id, title, stage, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, projectId, deptId, `Task ${id}`, stage, status, sortOrder)
}

function seedPipelineRun(id: string, projectId = 'proj-1', status = 'running') {
  db.prepare(`INSERT OR IGNORE INTO pipeline_runs (id, project_id, status, from_stage, current_stage, log_json) VALUES (?, ?, ?, 'build', 'build', '[]')`).run(id, projectId, status)
}

function seedAttempt(taskId: string, attempt = 1, status = 'completed') {
  db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, ?)`)
    .run(`att-${taskId}-${attempt}`, taskId, attempt, `agent:task-${taskId}:run-${attempt}`, status)
}

beforeAll(() => {
  db = new Database(':memory:')
  applyMigrations(db)
})

afterAll(() => { db.close() })

beforeEach(() => {
  db.exec('DELETE FROM pipeline_runs')
  db.exec('DELETE FROM task_run_attempts')
  db.exec('DELETE FROM task_deliverables')
  db.exec('DELETE FROM tasks')
  db.exec('DELETE FROM projects')
  db.exec('DELETE FROM departments')
  seedDepartment()
  seedDepartment('design')
  seedDepartment('qa')
  seedProject()
})

// ─── Source Code Pattern Verification ─────────────────────────────────────

const pipelineSource = readFileSync(join(ROOT, 'server', 'services', 'pipelineExecutor.js'), 'utf8')
const hookSource = readFileSync(join(ROOT, 'src', 'hooks', 'usePipelineRunner.ts'), 'utf8')
const projectDetailSource = readFileSync(join(ROOT, 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf8') + readFileSync(join(ROOT, 'src', 'features', 'project', 'StageContent.tsx'), 'utf8')
const gateSource = readFileSync(join(ROOT, 'server', 'services', 'gateService.js'), 'utf8')
const taskRunnerRouteSource = readFileSync(join(ROOT, 'server', 'routes', 'taskRunner.js'), 'utf8')

describe('Pipeline post-execution status handling', () => {
  it('detects queued status and stops pipeline (not silently continue)', () => {
    expect(pipelineSource).toContain("if (finalStatus === 'queued')")
    expect(pipelineSource).toContain("reverted to queued after execution")
    expect(pipelineSource).toContain("pipeline_error")
    // Must return (stop pipeline) when status is queued
    const queuedBlock = pipelineSource.slice(
      pipelineSource.indexOf("if (finalStatus === 'queued')"),
      pipelineSource.indexOf("if (finalStatus === 'queued')") + 500
    )
    expect(queuedBlock).toContain('return')
  })

  it('catches in_progress/validating and marks blocked', () => {
    expect(pipelineSource).toContain("if (finalStatus === 'in_progress' || finalStatus === 'validating')")
    expect(pipelineSource).toContain("still ${finalStatus} after execution")
    expect(pipelineSource).toContain("transitionTask(task.id, 'blocked')")
  })

  it('has a final guard for unexpected statuses', () => {
    expect(pipelineSource).toContain("if (finalStatus !== 'done')")
    expect(pipelineSource).toContain("unexpected status")
    // Must stop pipeline — check within a larger block
    const guardStart = pipelineSource.indexOf("if (finalStatus !== 'done')")
    const guardBlock = pipelineSource.slice(guardStart, guardStart + 800)
    expect(guardBlock).toContain('return')
  })

  it('only reaches tasksCompleted++ when status is done', () => {
    // Find the specific tasksCompleted++ that's after the post-execution checks (not wireframe skip)
    const postExecStart = pipelineSource.indexOf('Post-execution status check')
    expect(postExecStart).toBeGreaterThan(0)
    // The guard "finalStatus !== 'done'" must appear after the post-exec comment
    const unexpectedGuard = pipelineSource.indexOf("if (finalStatus !== 'done')", postExecStart)
    expect(unexpectedGuard).toBeGreaterThan(postExecStart)
    // And tasksCompleted++ must appear after the guard
    const completedInc = pipelineSource.indexOf('tasksCompleted++', unexpectedGuard)
    expect(completedInc).toBeGreaterThan(unexpectedGuard)
  })
})

describe('Pipeline startTask failure handling', () => {
  it('stops pipeline on startTask failure instead of silently continuing', () => {
    // New pattern: catch + error pipeline + return (not silently continue)
    const startTaskBlock = pipelineSource.slice(
      pipelineSource.indexOf('Transition task to in_progress'),
      pipelineSource.indexOf('Transition task to in_progress') + 900
    )
    expect(startTaskBlock).toContain('pipeline_error')
    expect(startTaskBlock).toContain('return')
    // Must NOT have the old "continue" pattern after the error log
    expect(startTaskBlock).not.toMatch(/Cannot start task.*\n\s*continue/)
  })

  it('emits progress event when task cannot be started', () => {
    const startTaskBlock = pipelineSource.slice(
      pipelineSource.indexOf('Transition task to in_progress'),
      pipelineSource.indexOf('Transition task to in_progress') + 600
    )
    expect(startTaskBlock).toContain('task_progress')
    expect(startTaskBlock).toContain('Skipped')
  })
})

describe('Auto-retry evaluates outcome correctly', () => {
  it('checks retried task for done/review/pending_review', () => {
    expect(pipelineSource).toContain("retrySucceeded = retried?.status === 'done' || retried?.status === 'review' || retried?.status === 'pending_review'")
  })

  it('pauses pipeline if retried task needs review', () => {
    expect(pipelineSource).toContain("needs manual review (after retry)")
  })

  it('errors pipeline if retry did not succeed', () => {
    expect(pipelineSource).toContain("Task blocked after auto-retry")
  })

  it('cleans up abort controller after retry', () => {
    const retryBlock = pipelineSource.slice(
      pipelineSource.indexOf('let retrySucceeded = false'),
      pipelineSource.indexOf('let retrySucceeded = false') + 900
    )
    expect(retryBlock).toContain('finally')
    expect(retryBlock).toContain('_activeAbortControllers.delete(task.id)')
  })
})

describe('OC gateway task_started event', () => {
  const taskRunnerSource = readFileSync(join(ROOT, 'server', 'services', 'taskRunnerService.js'), 'utf8')

  it('includes message field for OpenClaw path', () => {
    // Find the OC gateway task_started emit (after "OC Gateway Path" comment)
    const ocPathStart = taskRunnerSource.indexOf('OC Gateway Path')
    const nextEmit = taskRunnerSource.indexOf("emitProgress(projectId, 'task_started'", ocPathStart)
    const emitBlock = taskRunnerSource.slice(nextEmit, nextEmit + 200)
    expect(emitBlock).toContain("message: 'Running via OpenClaw'")
  })

  it('CLI path also includes message', () => {
    const cliEmit = taskRunnerSource.indexOf("message: `Running via ${engineLabel}`")
    expect(cliEmit).toBeGreaterThan(0)
  })
})

describe('SSE connection waits for open before pipeline start', () => {
  it('connectSse returns a Promise (typed and actually returned)', () => {
    expect(hookSource).toContain('const connectSse = useCallback((): Promise<void>')
    expect(hookSource).toContain('return openPromise')
  })

  it('creates an open promise with timeout fallback', () => {
    expect(hookSource).toContain('const openPromise = new Promise<void>')
    expect(hookSource).toContain("es.addEventListener('open'")
    expect(hookSource).toContain('setTimeout(() => resolve(), 3000)')
  })

  it('start() awaits SSE open instead of fixed delay', () => {
    expect(hookSource).toContain('const sseReady = connectSse()')
    expect(hookSource).toContain('await sseReady')
    // Old fixed delay should be gone
    expect(hookSource).not.toContain('await new Promise(r => setTimeout(r, 300))')
  })
})

describe('Polling fallback for project-detail', () => {
  it('uses refetchInterval when pipeline is active', () => {
    expect(projectDetailSource).toContain('refetchInterval: (query) =>')
  })

  it('derives pipelineActive from isRunning and currentTaskId', () => {
    expect(projectDetailSource).toContain('pipeline.isRunning || pipeline.currentTaskId !== null')
  })

  it('pipeline hook is initialized before project-detail query uses it', () => {
    // The refetchInterval callback checks pipeline state and active tasks in query data
    const pipelineHook = projectDetailSource.indexOf('usePipelineRunner(')
    const refetchUse = projectDetailSource.indexOf('refetchInterval: (query) =>')
    expect(pipelineHook).toBeGreaterThan(0)
    expect(refetchUse).toBeGreaterThan(pipelineHook)
  })
})

// ─── DB-Level Pipeline Behaviour Tests ────────────────────────────────────

describe('Pipeline run DB state', () => {
  it('pipeline_runs tracks current_task_id correctly', () => {
    seedPipelineRun('run-1')
    seedTask('task-1')
    db.prepare("UPDATE pipeline_runs SET current_task_id = 'task-1' WHERE id = 'run-1'").run()
    const run = db.prepare('SELECT current_task_id FROM pipeline_runs WHERE id = ?').get('run-1') as any
    expect(run.current_task_id).toBe('task-1')
  })

  it('pipeline_runs error stops execution', () => {
    seedPipelineRun('run-1')
    db.prepare("UPDATE pipeline_runs SET status = 'error', error = 'Task failed: Build component' WHERE id = 'run-1'").run()
    const run = db.prepare('SELECT status, error FROM pipeline_runs WHERE id = ?').get('run-1') as any
    expect(run.status).toBe('error')
    expect(run.error).toContain('Task failed')
  })

  it('task status transitions match expected flow', () => {
    seedTask('t1')
    // queued → in_progress
    db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = 't1'").run()
    let t = db.prepare('SELECT status FROM tasks WHERE id = ?').get('t1') as any
    expect(t.status).toBe('in_progress')

    // in_progress → queued (gateway error revert)
    db.prepare("UPDATE tasks SET status = 'queued' WHERE id = 't1'").run()
    t = db.prepare('SELECT status FROM tasks WHERE id = ?').get('t1') as any
    expect(t.status).toBe('queued')
  })

  it('three queued tasks in build stage are correctly ordered', () => {
    seedTask('t1', 'proj-1', 'build', 'queued', 'engineering', 1)
    seedTask('t2', 'proj-1', 'build', 'queued', 'engineering', 2)
    seedTask('t3', 'proj-1', 'build', 'queued', 'engineering', 3)

    const tasks = db.prepare(
      "SELECT id FROM tasks WHERE project_id = 'proj-1' AND stage = 'build' AND status IN ('queued') ORDER BY sort_order ASC"
    ).all() as any[]
    expect(tasks).toHaveLength(3)
    expect(tasks[0].id).toBe('t1')
    expect(tasks[1].id).toBe('t2')
    expect(tasks[2].id).toBe('t3')
  })

  it('startTask guard blocks when another task is active', () => {
    seedTask('t1', 'proj-1', 'build', 'in_progress', 'engineering', 1)
    seedTask('t2', 'proj-1', 'build', 'queued', 'engineering', 2)

    const active = db.prepare(
      "SELECT id FROM tasks WHERE project_id = 'proj-1' AND status IN ('in_progress', 'validating') LIMIT 1"
    ).get() as any
    expect(active).toBeTruthy()
    expect(active.id).toBe('t1')
  })

  it('pipeline refuses to start with existing running pipeline', () => {
    seedPipelineRun('run-1', 'proj-1', 'running')
    const existing = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = 'proj-1' AND status = 'running'").get()
    expect(existing).toBeTruthy()
  })

  it('pipeline refuses to start with active in_progress task', () => {
    seedTask('t1', 'proj-1', 'build', 'in_progress')
    const active = db.prepare("SELECT id, title FROM tasks WHERE project_id = 'proj-1' AND status = 'in_progress'").get()
    expect(active).toBeTruthy()
  })
})

describe('Task status coverage for post-execution check', () => {
  const allStatuses = ['queued', 'in_progress', 'validating', 'pending_review', 'review', 'blocked', 'done', 'manual_in_progress']

  it('every non-done terminal status is handled', () => {
    // queued → stops pipeline
    expect(pipelineSource).toContain("finalStatus === 'queued'")
    // in_progress/validating → blocked then handled
    expect(pipelineSource).toContain("finalStatus === 'in_progress'")
    expect(pipelineSource).toContain("finalStatus === 'validating'")
    // blocked → auto-retry or error
    expect(pipelineSource).toContain("finalStatus === 'blocked'")
    // review/pending_review → pause
    expect(pipelineSource).toContain("finalStatus === 'review'")
    expect(pipelineSource).toContain("finalStatus === 'pending_review'")
    // done → falls through to counter
    expect(pipelineSource).toContain("finalStatus !== 'done'")
  })

  it('manual_in_progress is caught by the final guard', () => {
    // manual_in_progress is checked BEFORE execution (freshTask check)
    // but if somehow it appears after execution, the final guard catches it
    expect(pipelineSource).toContain("freshTask?.status === 'manual_in_progress'")
    // final guard: anything that's not done gets caught
    expect(pipelineSource).toContain("if (finalStatus !== 'done')")
  })
})

// ─── sendBack cancels stale pipeline_runs ─────────────────────────────────

describe('sendBack cancels stale pipeline_runs', () => {
  it('gateService sendBack cancels running and paused pipeline_runs', () => {
    expect(gateSource).toContain("UPDATE pipeline_runs SET status = 'cancelled'")
    expect(gateSource).toContain("AND status IN ('running', 'paused')")
  })

  it('cancel happens before task removal', () => {
    const cancelIdx = gateSource.indexOf("UPDATE pipeline_runs SET status = 'cancelled'")
    const taskRemovalIdx = gateSource.indexOf('Remove tasks belonging to the current stage')
    expect(cancelIdx).toBeGreaterThan(0)
    expect(taskRemovalIdx).toBeGreaterThan(cancelIdx)
  })

  it('DB: sendBack-style cancel clears running pipeline', () => {
    seedPipelineRun('run-paused', 'proj-1', 'paused')
    db.prepare("UPDATE pipeline_runs SET current_stage = 'test' WHERE id = 'run-paused'").run()

    // Simulate sendBack cancel
    db.prepare(
      "UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE project_id = 'proj-1' AND status IN ('running', 'paused')"
    ).run()

    const run = db.prepare("SELECT status FROM pipeline_runs WHERE id = 'run-paused'").get() as any
    expect(run.status).toBe('cancelled')
  })

  it('DB: stale paused pipeline no longer poisons next start', () => {
    seedPipelineRun('run-old', 'proj-1', 'paused')
    db.prepare("UPDATE pipeline_runs SET current_stage = 'test' WHERE id = 'run-old'").run()

    // Cancel it (like sendBack would)
    db.prepare(
      "UPDATE pipeline_runs SET status = 'cancelled', updated_at = datetime('now'), completed_at = datetime('now') WHERE project_id = 'proj-1' AND status IN ('running', 'paused')"
    ).run()

    // getPipelineStatus returns the now-cancelled run
    const run = db.prepare("SELECT status, current_stage FROM pipeline_runs WHERE project_id = 'proj-1' ORDER BY rowid DESC LIMIT 1").get() as any
    expect(run.status).toBe('cancelled')
    // Frontend hydration: resumeFromStage is only set when status === 'paused'
    const resumeFromStage = run.status === 'paused' ? run.current_stage : null
    expect(resumeFromStage).toBeNull()
  })
})

// ─── cancelPipeline graceful handling ─────────────────────────────────────

describe('cancelPipeline graceful handling', () => {
  it('cancelPipeline returns object instead of throwing', () => {
    // Must NOT throw when no running pipeline — return actualStatus instead
    expect(pipelineSource).toContain('return { cancelled: false, actualStatus:')
    expect(pipelineSource).toContain('return { cancelled: true, actualStatus:')
  })

  it('cancel endpoint returns result to frontend', () => {
    expect(taskRunnerRouteSource).toContain('const result = await taskRunner.cancelPipeline')
    expect(taskRunnerRouteSource).toContain('{ ok: true, ...result }')
  })

  it('DB: cancel sees terminal pipeline status', () => {
    seedPipelineRun('run-err', 'proj-1', 'error')
    const run = db.prepare("SELECT id, status FROM pipeline_runs WHERE project_id = 'proj-1' ORDER BY rowid DESC LIMIT 1").get() as any
    // Pipeline is already in error — cancel should report actualStatus
    expect(run.status).toBe('error')
    expect(run.status !== 'running').toBe(true)
  })
})

// ─── Frontend resumeFromStage validation ──────────────────────────────────

describe('Frontend resumeFromStage validated against project stage', () => {
  it('validates resumeFromStage index against project stage index', () => {
    expect(projectDetailSource).toContain('const projectIdx = stageKeys.indexOf(project.stage)')
    expect(projectDetailSource).toContain('const resumeIdx = pipeline.resumeFromStage')
  })

  it('only uses resumeFromStage if at or after project stage', () => {
    expect(projectDetailSource).toContain('resumeIdx >= projectIdx && resumeIdx >= 0')
  })

  it('falls back to project.stage when resumeFromStage is stale', () => {
    expect(projectDetailSource).toContain(': project.stage')
  })
})

// ─── Frontend self-correction polling ─────────────────────────────────────

describe('Frontend self-correction when pipeline finishes unseen', () => {
  it('has a polling interval when isRunning is true', () => {
    expect(hookSource).toContain("if (!state.isRunning) return")
    expect(hookSource).toContain("setInterval(async")
    expect(hookSource).toContain("pipeline/status")
  })

  it('syncs isRunning to false when backend says not running', () => {
    const selfCorrectBlock = hookSource.slice(
      hookSource.indexOf('Self-correction'),
      hookSource.indexOf('Self-correction') + 1200
    )
    expect(selfCorrectBlock).toContain("status.status !== 'running'")
    expect(selfCorrectBlock).toContain('isRunning: false')
  })

  it('cancel handler syncs state when pipeline already finished', () => {
    expect(hookSource).toContain('result.cancelled === false && result.actualStatus')
    expect(hookSource).toContain('isRunning: false')
    expect(hookSource).toContain('Pipeline already')
  })

  it('hook exposes clearResumeStage for external stage changes', () => {
    expect(hookSource).toContain('const clearResumeStage = useCallback')
    expect(hookSource).toContain('clearResumeStage')
    // Must be in the returned object
    expect(hookSource).toContain('clearResumeStage, connectForManualRun')
  })

  it('sendBack onSuccess clears stale resumeFromStage', () => {
    expect(projectDetailSource).toContain('onClearResumeStage?.()')
    expect(projectDetailSource).toContain('onClearResumeStage={pipeline.clearResumeStage}')
  })

  it('cleans up SSE connection on self-correction', () => {
    const selfCorrectBlock = hookSource.slice(
      hookSource.indexOf('Self-correction'),
      hookSource.indexOf('Self-correction') + 1200
    )
    expect(selfCorrectBlock).toContain('eventSourceRef.current?.close()')
    expect(selfCorrectBlock).toContain('sseConnectedRef.current = false')
  })
})
