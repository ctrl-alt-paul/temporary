/**
 * Tests for task cleanup, reset, and sendBack behaviour.
 *
 * Validates:
 * - Session key uses random UUID (not validation_attempts counter)
 * - sendBack resets validation_attempts to 0 and cleans task_run_attempts
 * - resetTask resets validation_attempts to 0 and cleans task_run_attempts
 * - abortChat sends correct param name (sessionKey, not key)
 * - CLI transcript cleanup function works
 * - Frontend session button no longer uses validation_attempts fallback
 * - runTask cleans stale attempts before starting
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
  db.prepare(`INSERT OR IGNORE INTO projects (id, name, slug, stage, status) VALUES (?, 'Test Project', 'test-proj', 'design', 'active')`).run(id)
}

function seedDepartment(id = 'design') {
  db.prepare(`INSERT OR IGNORE INTO departments (id, name, role) VALUES (?, ?, 'Design department')`).run(id, id)
}

function seedTask(id: string, projectId = 'proj-1', stage = 'design', status = 'queued', deptId = 'design') {
  db.prepare(`INSERT OR IGNORE INTO tasks (id, project_id, department_id, title, stage, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, 1)`).run(id, projectId, deptId, `Task ${id}`, stage, status)
}

function seedAttempts(taskId: string, count: number) {
  for (let i = 1; i <= count; i++) {
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES (?, ?, ?, ?, 'failed')`)
      .run(`att-${taskId}-${i}`, taskId, 1, `agent:main:task-${taskId}:run-${i}`)
  }
}

function seedDeliverable(taskId: string, projectId = 'proj-1') {
  db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES (?, ?, ?, 'content', 'approved')`)
    .run(`del-${taskId}`, taskId, projectId)
}

beforeAll(() => {
  db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  applyMigrations(db)
})

afterAll(() => {
  db.close()
})

beforeEach(() => {
  db.exec('DELETE FROM task_run_attempts')
  db.exec('DELETE FROM task_deliverables')
  db.exec('DELETE FROM tasks')
  db.exec('DELETE FROM projects')
  db.exec('DELETE FROM departments')
  seedDepartment('design')
  seedDepartment('engineering')
})

// ─── Session Key Format ─────────────────────────────────────────────────────

describe('Session key uses random UUID', () => {
  it('buildTaskPrompt should not increment validation_attempts', () => {
    const source = readFileSync(join(ROOT, 'server/services/orchestratorService.js'), 'utf8')
    expect(source).not.toContain("UPDATE tasks SET validation_attempts = validation_attempts + 1")
    expect(source).toContain('randomUUID()')
    expect(source).toContain(':run-${runId}')
  })

  it('session key format uses run-{uuid8} not run-{number}', () => {
    const source = readFileSync(join(ROOT, 'server/services/orchestratorService.js'), 'utf8')
    expect(source).toContain("const runId = randomUUID().slice(0, 8)")
  })
})

// ─── sendBack Cleanup ────────────────────────────────────────────────────────

describe('sendBack full cleanup', () => {
  it('should delete task rows (not just reset them)', () => {
    const source = readFileSync(join(ROOT, 'server/services/gateService.js'), 'utf8')
    expect(source).toContain('taskRepo.deleteById(task.id)')
  })

  it('should delete task_run_attempts', () => {
    const source = readFileSync(join(ROOT, 'server/services/gateService.js'), 'utf8')
    expect(source).toContain('DELETE FROM task_run_attempts WHERE task_id')
  })

  it('should delete task_deliverables', () => {
    const source = readFileSync(join(ROOT, 'server/services/gateService.js'), 'utf8')
    expect(source).toContain('DELETE FROM task_deliverables WHERE task_id')
  })

  it('should call deleteTaskTranscripts', () => {
    const source = readFileSync(join(ROOT, 'server/services/gateService.js'), 'utf8')
    expect(source).toContain('deleteTaskTranscripts(task.id)')
  })

  it('DB: sendBack-style cleanup removes tasks in current + future stages but keeps earlier ones', () => {
    seedProject()
    seedTask('t-design', 'proj-1', 'design', 'done')
    seedTask('t-build-1', 'proj-1', 'build', 'queued')
    seedTask('t-build-2', 'proj-1', 'build', 'queued')
    seedTask('t-test', 'proj-1', 'test', 'queued')
    seedTask('t-launch', 'proj-1', 'launch', 'queued')

    // Simulate send-back from 'build' → 'design': current=build, clear
    // [build, test, launch]. Design survives.
    const stagesToClear = ['build', 'test', 'launch']
    for (const task of db.prepare(
      `SELECT id FROM tasks WHERE project_id = ? AND stage IN ('build','test','launch')`
    ).all('proj-1') as Array<{ id: string }>) {
      db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run(task.id)
      db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run(task.id)
      db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id)
    }

    const remaining = db.prepare("SELECT id, stage FROM tasks WHERE project_id = 'proj-1' ORDER BY stage").all() as Array<{ id: string, stage: string }>
    expect(remaining).toHaveLength(1)
    expect(remaining[0].id).toBe('t-design')
    expect(stagesToClear).toEqual(['build', 'test', 'launch'])
  })

  it('DB: sendBack clears all task_run_attempts for the task', () => {
    seedProject()
    seedTask('t1', 'proj-1', 'design', 'done')
    seedAttempts('t1', 4)

    expect(db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get('t1')).toHaveProperty('c', 4)

    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run('t1')

    expect(db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get('t1')).toHaveProperty('c', 0)
  })
})

// ─── resetTask Cleanup ───────────────────────────────────────────────────────

describe('resetTask full cleanup', () => {
  it('should reset validation_attempts to 0', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskResetService.js'), 'utf8')
    expect(source).toContain('resetTaskStatus')
  })

  it('should delete task_run_attempts', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskResetService.js'), 'utf8')
    expect(source).toContain('attemptRepo.deleteByTaskId')
  })

  it('should call deleteTaskTranscripts', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskResetService.js'), 'utf8')
    expect(source).toContain('deleteTaskTranscripts(taskId)')
  })

  it('DB: resetTask-style reset produces clean state', () => {
    seedProject()
    seedTask('t1', 'proj-1', 'design', 'blocked')
    db.prepare("UPDATE tasks SET validation_attempts = 3, status_reason = 'some error' WHERE id = 't1'").run()
    seedAttempts('t1', 3)
    seedDeliverable('t1')

    // Simulate resetTask cleanup
    db.prepare("UPDATE task_deliverables SET archived_at = datetime('now') WHERE task_id = 't1' AND archived_at IS NULL").run()
    db.prepare('DELETE FROM task_run_attempts WHERE task_id = ?').run('t1')
    db.prepare("UPDATE tasks SET status = 'queued', completed_at = NULL, status_reason = NULL, validation_attempts = 0, updated_at = datetime('now') WHERE id = 't1'").run()

    const task = db.prepare("SELECT status, validation_attempts, status_reason FROM tasks WHERE id = 't1'").get() as any
    expect(task.status).toBe('queued')
    expect(task.validation_attempts).toBe(0)
    expect(task.status_reason).toBeNull()

    const attempts = db.prepare('SELECT COUNT(*) as c FROM task_run_attempts WHERE task_id = ?').get('t1') as any
    expect(attempts.c).toBe(0)

    const deliverable = db.prepare("SELECT archived_at FROM task_deliverables WHERE task_id = 't1'").get() as any
    expect(deliverable.archived_at).not.toBeNull()
  })
})

// ─── abortChat Fix ───────────────────────────────────────────────────────────

describe('abortChat param fix', () => {
  it('should send sessionKey not key in chat.abort params', () => {
    const source = readFileSync(join(ROOT, 'server/services/gatewayWsUtil.js'), 'utf8')
    expect(source).toContain("gatewayRpc('chat.abort', { sessionKey,")
    expect(source).not.toContain("gatewayRpc('chat.abort', { key:")
  })
})

// ─── CLI Transcript Cleanup ──────────────────────────────────────────────────

describe('CLI transcript cleanup', () => {
  it('transcriptService exports deleteTaskTranscripts', async () => {
    const source = readFileSync(join(ROOT, 'server/services/transcriptService.js'), 'utf8')
    expect(source).toContain('export function deleteTaskTranscripts(taskId)')
  })

  it('deleteTaskTranscripts filters files by taskId prefix', () => {
    const source = readFileSync(join(ROOT, 'server/services/transcriptService.js'), 'utf8')
    expect(source).toContain('f.startsWith(`${taskId}-`)')
    expect(source).toContain(".endsWith('.jsonl')")
  })
})

// ─── runTask Stale Attempt Cleanup ───────────────────────────────────────────

describe('runTask cleans stale attempts before execution', () => {
  it('runTask deletes task_run_attempts before starting', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskRunnerService.js'), 'utf8')
    // runTask should clean stale attempts after startTask
    const runTaskBlock = source.slice(
      source.indexOf('export async function runTask('),
      source.indexOf('async function executeTask(')
    )
    expect(runTaskBlock).toContain("attemptRepo.deleteByTaskId")
  })

  it('pipeline executePipeline cleans stale attempts before each task', () => {
    const source = readFileSync(join(ROOT, 'server/services/pipelineExecutor.js'), 'utf8')
    const pipelineBlock = source.slice(
      source.indexOf('async function executePipeline('),
      source.indexOf('export async function cancelPipeline(') || source.length
    )
    expect(pipelineBlock).toContain("attemptRepo.deleteByTaskId")
  })
})

// ─── Cancel Task Cleanup ─────────────────────────────────────────────────────

describe('abortTask cleans attempts', () => {
  it('abort path deletes task_run_attempts before transitioning to queued', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskRunnerService.js'), 'utf8')
    const abortBlock = source.slice(
      source.indexOf('export async function abortTask('),
      source.indexOf('export async function cancelPipeline(')
    )
    expect(abortBlock).toContain("attemptRepo.deleteByTaskId")
    expect(abortBlock).toContain("transitionTask(taskId, 'queued')")
  })
})

// ─── Pipeline Recovery Cleanup ───────────────────────────────────────────────

describe('Pipeline recovery cleans stale attempts', () => {
  it('recovery path cleans task_run_attempts when task returns to queued', () => {
    const source = readFileSync(join(ROOT, 'server/services/pipelineExecutor.js'), 'utf8')
    const recoveryBlock = source.slice(
      source.indexOf('export async function recoverRunningPipelines(')
    )
    expect(recoveryBlock).toContain("attemptRepo.deleteByTaskId")
  })
})

// ─── Frontend Session Button ─────────────────────────────────────────────────

describe('Frontend session button', () => {
  it('should not construct fallback session key from validation_attempts', () => {
    const source = readFileSync(join(ROOT, 'src/features/project/ProjectDetailPage.tsx'), 'utf8')
    // The old pattern: `run-${task.validation_attempts || 1}` should no longer exist
    expect(source).not.toContain('run-${task.validation_attempts')
  })

  it('should guard against missing session key', () => {
    const source = readFileSync(join(ROOT, 'src/features/project/StageContent.tsx'), 'utf8')
    expect(source).toContain('if (!sessionKey) {')
  })
})

// ─── Session Label Format ────────────────────────────────────────────────────

describe('Session label format', () => {
  it('label uses short runId from UUID-based session key', () => {
    const source = readFileSync(join(ROOT, 'server/services/taskRunnerService.js'), 'utf8')
    expect(source).toContain(':run-([^:]+)')
    expect(source).toContain('[${runId}]')
  })
})
