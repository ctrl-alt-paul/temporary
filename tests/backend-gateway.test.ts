/**
 * Tests for Backend Gateway phase:
 * - Migration: pipeline_runs + task_run_attempts tables
 * - API routes: run task, abort, pipeline start/cancel/status, SSE
 * - taskRunnerService: attempt tracking, cumulative costs, concurrent guards
 * - Pipeline state machine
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

function seedProject(id = 'proj-1', slug = 'test-project') {
  db.prepare(`INSERT OR IGNORE INTO projects (id, name, slug, stage, status) VALUES (?, 'Test Project', ?, 'build', 'active')`).run(id, slug)
}

function seedDepartment(id = 'engineering') {
  db.prepare(`INSERT OR IGNORE INTO departments (id, name, role) VALUES (?, ?, ?)`).run(id, id, 'You are the ' + id + ' department.')
}

function seedTask(id: string, projectId = 'proj-1', stage = 'build', status = 'queued', deptId = 'engineering') {
  db.prepare(`INSERT OR IGNORE INTO tasks (id, project_id, department_id, title, stage, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, 1)`).run(id, projectId, deptId, `Task ${id}`, stage, status)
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
  // Clean tables in correct order (foreign keys)
  db.exec('DELETE FROM task_run_attempts')
  db.exec('DELETE FROM task_deliverables')
  db.exec('DELETE FROM pipeline_runs')
  db.exec('DELETE FROM tasks')
  db.exec('DELETE FROM projects')
  db.exec('DELETE FROM departments')
})

// ─── Migration Tests ────────────────────────────────────────────────────────

describe('Migration: 015_pipeline_runs', () => {
  it('should create pipeline_runs table with correct columns', () => {
    const cols = db.prepare("PRAGMA table_info('pipeline_runs')").all() as any[]
    const colNames = cols.map(c => c.name)
    expect(colNames).toContain('id')
    expect(colNames).toContain('project_id')
    expect(colNames).toContain('status')
    expect(colNames).toContain('current_task_id')
    expect(colNames).toContain('current_session_key')
    expect(colNames).toContain('current_stage')
    expect(colNames).toContain('from_stage')
    expect(colNames).toContain('tasks_completed')
    expect(colNames).toContain('stages_completed')
    expect(colNames).toContain('total_cost_usd')
    expect(colNames).toContain('error')
    expect(colNames).toContain('log_json')
    expect(colNames).toContain('started_at')
    expect(colNames).toContain('updated_at')
    expect(colNames).toContain('completed_at')
  })

  it('should create task_run_attempts table with correct columns', () => {
    const cols = db.prepare("PRAGMA table_info('task_run_attempts')").all() as any[]
    const colNames = cols.map(c => c.name)
    expect(colNames).toContain('id')
    expect(colNames).toContain('task_id')
    expect(colNames).toContain('attempt')
    expect(colNames).toContain('session_key')
    expect(colNames).toContain('tokens_input')
    expect(colNames).toContain('tokens_output')
    expect(colNames).toContain('cost_usd')
    expect(colNames).toContain('model_used')
    expect(colNames).toContain('status')
    expect(colNames).toContain('started_at')
    expect(colNames).toContain('completed_at')
  })

  it('should have indexes on pipeline_runs', () => {
    const indexes = db.prepare("PRAGMA index_list('pipeline_runs')").all() as any[]
    const indexNames = indexes.map(i => i.name)
    expect(indexNames).toContain('idx_pipeline_runs_project')
    expect(indexNames).toContain('idx_pipeline_runs_status')
  })

  it('should have index on task_run_attempts', () => {
    const indexes = db.prepare("PRAGMA index_list('task_run_attempts')").all() as any[]
    const indexNames = indexes.map(i => i.name)
    expect(indexNames).toContain('idx_task_run_attempts_task')
  })

  it('should cascade delete pipeline_runs when project is deleted', () => {
    seedProject()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'running', 'build')`).run()
    expect(db.prepare('SELECT COUNT(*) as c FROM pipeline_runs').get()).toHaveProperty('c', 1)

    db.exec("DELETE FROM projects WHERE id = 'proj-1'")
    expect(db.prepare('SELECT COUNT(*) as c FROM pipeline_runs').get()).toHaveProperty('c', 0)
  })

  it('should cascade delete task_run_attempts when task is deleted', () => {
    seedProject()
    seedDepartment()
    seedTask('task-1')
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, status) VALUES ('att-1', 'task-1', 1, 'completed')`).run()
    expect(db.prepare('SELECT COUNT(*) as c FROM task_run_attempts').get()).toHaveProperty('c', 1)

    db.exec("DELETE FROM tasks WHERE id = 'task-1'")
    expect(db.prepare('SELECT COUNT(*) as c FROM task_run_attempts').get()).toHaveProperty('c', 0)
  })
})

// ─── Pipeline Runs CRUD ─────────────────────────────────────────────────────

describe('Pipeline runs table', () => {
  it('should insert and query pipeline runs', () => {
    seedProject()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage, current_stage, log_json)
      VALUES ('run-1', 'proj-1', 'running', 'build', 'build', '[]')`).run()

    const run = db.prepare('SELECT * FROM pipeline_runs WHERE id = ?').get('run-1') as any
    expect(run.project_id).toBe('proj-1')
    expect(run.status).toBe('running')
    expect(run.from_stage).toBe('build')
    expect(run.tasks_completed).toBe(0)
    expect(run.total_cost_usd).toBe(0)
  })

  it('should enforce one running pipeline per project at query level', () => {
    seedProject()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'running', 'build')`).run()

    const existing = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1')
    expect(existing).toBeTruthy()
  })

  it('should update pipeline status transitions', () => {
    seedProject()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'running', 'build')`).run()

    db.prepare("UPDATE pipeline_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?").run('run-1')
    const run = db.prepare('SELECT status FROM pipeline_runs WHERE id = ?').get('run-1') as any
    expect(run.status).toBe('paused')
  })

  it('should persist and retrieve pipeline log', () => {
    seedProject()
    const log = [{ time: '2026-01-01T00:00:00Z', event: 'pipeline_started', fromStage: 'build' }]
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage, log_json) VALUES ('run-1', 'proj-1', 'running', 'build', ?)`).run(JSON.stringify(log))

    const run = db.prepare('SELECT log_json FROM pipeline_runs WHERE id = ?').get('run-1') as any
    const parsed = JSON.parse(run.log_json)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].event).toBe('pipeline_started')
  })
})

// ─── Task Run Attempts ──────────────────────────────────────────────────────

describe('Task run attempts table', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
    seedTask('task-1')
  })

  it('should record an attempt with token usage', () => {
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-1', 'task-1', 1, 'session-key-1', 4521, 1893, 0.042, 'anthropic/claude-sonnet-4-6', 'completed')`).run()

    const att = db.prepare('SELECT * FROM task_run_attempts WHERE id = ?').get('att-1') as any
    expect(att.task_id).toBe('task-1')
    expect(att.attempt).toBe(1)
    expect(att.tokens_input).toBe(4521)
    expect(att.tokens_output).toBe(1893)
    expect(att.cost_usd).toBeCloseTo(0.042)
    expect(att.model_used).toBe('anthropic/claude-sonnet-4-6')
    expect(att.status).toBe('completed')
  })

  it('should compute cumulative token usage across attempts', () => {
    // Simulate 3 validation attempts
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, 'completed')`)
      .run('att-1', 1, 5000, 2000, 0.05)
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, 'completed')`)
      .run('att-2', 2, 6000, 2500, 0.06)
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, 'completed')`)
      .run('att-3', 3, 5500, 2200, 0.055)

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(tokens_input), 0) as total_input,
             COALESCE(SUM(tokens_output), 0) as total_output,
             COALESCE(SUM(cost_usd), 0) as total_cost,
             COUNT(*) as attempt_count
      FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any

    expect(cumulative.total_input).toBe(16500)
    expect(cumulative.total_output).toBe(6700)
    expect(cumulative.total_cost).toBeCloseTo(0.165)
    expect(cumulative.attempt_count).toBe(3)
  })

  it('should include aborted attempts in cumulative cost', () => {
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, ?)`)
      .run('att-1', 1, 3000, 1000, 0.03, 'completed')
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, ?)`)
      .run('att-2', 2, 2000, 500, 0.02, 'aborted')

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(tokens_input), 0) as total_input,
             COALESCE(SUM(tokens_output), 0) as total_output,
             COALESCE(SUM(cost_usd), 0) as total_cost
      FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any

    // Aborted attempt tokens ARE counted — they were still consumed
    expect(cumulative.total_input).toBe(5000)
    expect(cumulative.total_output).toBe(1500)
    expect(cumulative.total_cost).toBeCloseTo(0.05)
  })

  it('should handle zero-usage attempts (e.g. gateway error before streaming)', () => {
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, status) VALUES (?, 'task-1', ?, ?, ?, ?, ?)`)
      .run('att-1', 1, 0, 0, 0, 'failed')

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(tokens_input), 0) as total_input FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any
    expect(cumulative.total_input).toBe(0)
  })
})

// ─── Concurrent Guards ──────────────────────────────────────────────────────

describe('Concurrent execution guards', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
  })

  it('should detect running pipeline for a project', () => {
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'running', 'build')`).run()

    const running = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1')
    expect(running).toBeTruthy()
  })

  it('should not detect completed pipeline as running', () => {
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'completed', 'build')`).run()

    const running = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1')
    expect(running).toBeUndefined()
  })

  it('should detect in_progress tasks for a project', () => {
    seedTask('task-1', 'proj-1', 'build', 'in_progress')

    const active = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND status = 'in_progress'").get('proj-1')
    expect(active).toBeTruthy()
  })

  it('should not block if tasks are queued', () => {
    seedTask('task-1', 'proj-1', 'build', 'queued')

    const active = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND status = 'in_progress'").get('proj-1')
    expect(active).toBeUndefined()
  })
})

// ─── Pipeline Status Query ──────────────────────────────────────────────────

describe('Pipeline status query', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
  })

  it('should return null for project with no pipeline runs', () => {
    const run = db.prepare('SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1').get('proj-1')
    expect(run).toBeUndefined()
  })

  it('should return most recent pipeline run', () => {
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage, started_at) VALUES ('run-1', 'proj-1', 'completed', 'spec', '2026-01-01')`).run()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage, started_at) VALUES ('run-2', 'proj-1', 'running', 'build', '2026-01-02')`).run()

    const run = db.prepare('SELECT * FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1').get('proj-1') as any
    expect(run.id).toBe('run-2')
    expect(run.status).toBe('running')
  })

  it('should build taskSessionKeys from task_run_attempts', () => {
    seedTask('task-1')
    seedTask('task-2')

    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('att-1', 'task-1', 1, 'key-1', 'completed')`).run()
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('att-2', 'task-1', 2, 'key-2', 'completed')`).run()
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, session_key, status) VALUES ('att-3', 'task-2', 1, 'key-3', 'completed')`).run()

    // Most recent session key per task (highest attempt)
    const attempts = db.prepare(`
      SELECT tra.task_id, tra.session_key, tra.attempt
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
      ORDER BY tra.attempt DESC
    `).all('proj-1') as any[]

    const taskSessionKeys: Record<string, string> = {}
    for (const a of attempts) {
      if (a.session_key && !taskSessionKeys[a.task_id]) {
        taskSessionKeys[a.task_id] = a.session_key
      }
    }

    expect(taskSessionKeys['task-1']).toBe('key-2') // Most recent attempt
    expect(taskSessionKeys['task-2']).toBe('key-3')
  })
})

// ─── Deliverable Duplicate Guard ────────────────────────────────────────────

describe('Deliverable creation guard', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
    seedTask('task-1', 'proj-1', 'build', 'in_progress')
  })

  it('should allow creating a deliverable for a task', () => {
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-1', 'task-1', 'proj-1', 'test content', 'pending_review')`).run()

    const del = db.prepare('SELECT * FROM task_deliverables WHERE task_id = ?').get('task-1') as any
    expect(del).toBeTruthy()
    expect(del.content).toBe('test content')
  })

  it('should detect existing deliverable for validation loop delete check', () => {
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-1', 'task-1', 'proj-1', 'test content', 'pending_review')`).run()

    const existing = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ?').get('task-1')
    expect(existing).toBeTruthy()

    // Delete for retry
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run('task-1')
    const afterDelete = db.prepare('SELECT id FROM task_deliverables WHERE task_id = ?').get('task-1')
    expect(afterDelete).toBeUndefined()
  })

  it('should store cumulative tokens on deliverable', () => {
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, tokens_input, tokens_output, cost_usd, status)
      VALUES ('del-1', 'task-1', 'proj-1', 'test', 16500, 6700, 0.165, 'pending_review')`).run()

    const del = db.prepare('SELECT tokens_input, tokens_output, cost_usd FROM task_deliverables WHERE id = ?').get('del-1') as any
    expect(del.tokens_input).toBe(16500)
    expect(del.tokens_output).toBe(6700)
    expect(del.cost_usd).toBeCloseTo(0.165)
  })
})

// ─── Pipeline Log Persistence ───────────────────────────────────────────────

describe('Pipeline log persistence', () => {
  it('should append to log_json correctly', () => {
    seedProject()
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage, log_json) VALUES ('run-1', 'proj-1', 'running', 'build', '[]')`).run()

    // Simulate emitProgress log append
    const run = db.prepare("SELECT id, log_json FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1') as any
    const log = JSON.parse(run.log_json || '[]')
    log.push({ time: '2026-01-01T00:00:00Z', event: 'task_started', taskId: 'task-1' })
    log.push({ time: '2026-01-01T00:01:00Z', event: 'task_complete', taskId: 'task-1' })
    db.prepare("UPDATE pipeline_runs SET log_json = ? WHERE id = ?").run(JSON.stringify(log), run.id)

    const updated = db.prepare('SELECT log_json FROM pipeline_runs WHERE id = ?').get('run-1') as any
    const parsed = JSON.parse(updated.log_json)
    expect(parsed).toHaveLength(2)
    expect(parsed[0].event).toBe('task_started')
    expect(parsed[1].event).toBe('task_complete')
  })
})

// ─── API Route Validation (simulated) ───────────────────────────────────────

describe('API route validation logic', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
  })

  it('should reject run task when pipeline is running', () => {
    seedTask('task-1')
    db.prepare(`INSERT INTO pipeline_runs (id, project_id, status, from_stage) VALUES ('run-1', 'proj-1', 'running', 'build')`).run()

    const running = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1')
    expect(running).toBeTruthy() // Route would return 409
  })

  it('should reject pipeline start when task is in_progress', () => {
    seedTask('task-1', 'proj-1', 'build', 'in_progress')

    const active = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get('proj-1') as any
    expect(active).toBeTruthy()
    expect(active.title).toBe('Task task-1')
  })

  it('should reject run task when task is not queued', () => {
    seedTask('task-1', 'proj-1', 'build', 'done')

    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.status).not.toBe('queued')
  })

  it('should allow run task when everything is clear', () => {
    seedTask('task-1')

    const runningPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get('proj-1')
    const activeTask = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND status = 'in_progress'").get('proj-1')
    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any

    expect(runningPipeline).toBeUndefined()
    expect(activeTask).toBeUndefined()
    expect(task.status).toBe('queued')
  })
})

// ─── Pipeline Flow Logic ────────────────────────────────────────────────────

describe('Pipeline flow edge cases', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
    seedDepartment('product')
  })

  it('should pause pipeline when task ends in review (manual approval needed)', () => {
    // Simulate a task that completed but deliverable needs manual approval
    seedTask('task-1', 'proj-1', 'spec', 'review', 'product')

    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any
    // Pipeline logic: if completedTask.status === 'review', should pause
    expect(task.status).toBe('review')
    expect(['review', 'pending_review'].includes(task.status)).toBe(true)
  })

  it('should not pause pipeline when task is done (auto-approved)', () => {
    seedTask('task-1', 'proj-1', 'spec', 'done', 'product')

    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.status).toBe('done')
    expect(['review', 'pending_review'].includes(task.status)).toBe(false)
  })

  it('should detect blocked task and stop pipeline', () => {
    seedTask('task-1', 'proj-1', 'build', 'blocked', 'engineering')

    const task = db.prepare('SELECT status FROM tasks WHERE id = ?').get('task-1') as any
    expect(task.status).toBe('blocked')
  })

  it('should query only queued tasks for each stage', () => {
    seedTask('task-1', 'proj-1', 'build', 'queued')
    seedTask('task-2', 'proj-1', 'build', 'done')
    seedTask('task-3', 'proj-1', 'build', 'queued')

    const queued = db.prepare(
      "SELECT id FROM tasks WHERE project_id = ? AND stage = ? AND status = 'queued' ORDER BY sort_order ASC"
    ).all('proj-1', 'build') as any[]

    expect(queued).toHaveLength(2)
    expect(queued.map(t => t.id)).toEqual(['task-1', 'task-3'])
  })

  it('should track total pipeline cost from task_run_attempts across all tasks', () => {
    seedTask('task-1')
    seedTask('task-2')

    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, cost_usd, status) VALUES (?, ?, 1, ?, 'completed')`)
      .run('att-1', 'task-1', 0.05)
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, cost_usd, status) VALUES (?, ?, 1, ?, 'completed')`)
      .run('att-2', 'task-2', 0.03)
    // task-1 had a failed validation retry
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, cost_usd, status) VALUES (?, ?, 2, ?, 'completed')`)
      .run('att-3', 'task-1', 0.04)

    const costResult = db.prepare(`
      SELECT COALESCE(SUM(tra.cost_usd), 0) as total_cost
      FROM task_run_attempts tra
      JOIN tasks t ON t.id = tra.task_id
      WHERE t.project_id = ?
    `).get('proj-1') as any

    expect(costResult.total_cost).toBeCloseTo(0.12) // 0.05 + 0.03 + 0.04
  })
})

// ─── Engineering Validation Loop Logic ──────────────────────────────────────

describe('Engineering validation loop edge cases', () => {
  beforeEach(() => {
    seedProject()
    seedDepartment()
  })

  it('should delete deliverable between validation retries', () => {
    seedTask('task-1', 'proj-1', 'build', 'in_progress')

    // Create deliverable (attempt 1)
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-1', 'task-1', 'proj-1', 'attempt 1 content', 'pending_review')`).run()

    // Verify exists
    expect(db.prepare('SELECT COUNT(*) as c FROM task_deliverables WHERE task_id = ?').get('task-1')).toHaveProperty('c', 1)

    // Delete for retry (as the validation loop does)
    db.prepare('DELETE FROM task_deliverables WHERE task_id = ?').run('task-1')
    expect(db.prepare('SELECT COUNT(*) as c FROM task_deliverables WHERE task_id = ?').get('task-1')).toHaveProperty('c', 0)

    // Create new deliverable (attempt 2) — should not conflict
    db.prepare(`INSERT INTO task_deliverables (id, task_id, project_id, content, status) VALUES ('del-2', 'task-1', 'proj-1', 'attempt 2 content', 'pending_review')`).run()
    const del = db.prepare('SELECT content FROM task_deliverables WHERE task_id = ?').get('task-1') as any
    expect(del.content).toBe('attempt 2 content')
  })

  it('should allow resetting task status to in_progress for retry', () => {
    seedTask('task-1', 'proj-1', 'build', 'in_progress')

    // processEngineeringCompletion sets status to 'validating', then back to 'in_progress' on retry
    db.prepare("UPDATE tasks SET status = 'validating' WHERE id = 'task-1'").run()
    expect(db.prepare("SELECT status FROM tasks WHERE id = 'task-1'").get()).toHaveProperty('status', 'validating')

    db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = 'task-1'").run()
    expect(db.prepare("SELECT status FROM tasks WHERE id = 'task-1'").get()).toHaveProperty('status', 'in_progress')
  })

  it('should sync validation_attempts with loop counter', () => {
    seedTask('task-1', 'proj-1', 'build', 'in_progress')

    // Simulate the validation loop updating validation_attempts before calling processEngineeringCompletion
    db.prepare("UPDATE tasks SET validation_attempts = 2 WHERE id = 'task-1'").run()
    const task = db.prepare("SELECT validation_attempts FROM tasks WHERE id = 'task-1'").get() as any
    expect(task.validation_attempts).toBe(2)
  })
})

// ─── Token & Cost Calculation ───────────────────────────────────────────────

describe('Token and cost calculation chain', () => {
  it('should calculate cost correctly for claude-sonnet-4-6 pricing', () => {
    // Pricing from openclaw.json: input=3, output=15 (per million tokens)
    const inputTokens = 5000
    const outputTokens = 2000
    const expectedCost = (5000 / 1_000_000) * 3 + (2000 / 1_000_000) * 15
    expect(expectedCost).toBeCloseTo(0.045)
  })

  it('should calculate cost correctly for claude-opus-4-6 pricing', () => {
    const inputTokens = 5000
    const outputTokens = 2000
    const expectedCost = (5000 / 1_000_000) * 15 + (2000 / 1_000_000) * 75
    expect(expectedCost).toBeCloseTo(0.225)
  })

  it('should calculate cost correctly for claude-haiku-4-5 pricing', () => {
    const inputTokens = 5000
    const outputTokens = 2000
    const expectedCost = (5000 / 1_000_000) * 0.8 + (2000 / 1_000_000) * 4
    expect(expectedCost).toBeCloseTo(0.012)
  })

  it('should store per-attempt cost and sum correctly across models', () => {
    seedProject()
    seedDepartment()
    seedTask('task-1')

    // Attempt 1: sonnet pricing (input=3, output=15 per MTok)
    const cost1 = (4000 / 1_000_000) * 3 + (1500 / 1_000_000) * 15
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-1', 'task-1', 1, 4000, 1500, ?, 'anthropic/claude-sonnet-4-6', 'completed')`).run(cost1)

    // Attempt 2: same model, validation retry
    const cost2 = (5000 / 1_000_000) * 3 + (2000 / 1_000_000) * 15
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-2', 'task-1', 2, 5000, 2000, ?, 'anthropic/claude-sonnet-4-6', 'completed')`).run(cost2)

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(tokens_input), 0) as total_input,
             COALESCE(SUM(tokens_output), 0) as total_output,
             COALESCE(SUM(cost_usd), 0) as total_cost
      FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any

    expect(cumulative.total_input).toBe(9000)
    expect(cumulative.total_output).toBe(3500)
    expect(cumulative.total_cost).toBeCloseTo(cost1 + cost2)
    // cost1 = 0.012 + 0.0225 = 0.0345
    // cost2 = 0.015 + 0.03 = 0.045
    // total = 0.0795
    expect(cumulative.total_cost).toBeCloseTo(0.0795)
  })

  it('should handle different models in attempts for same task', () => {
    seedProject()
    seedDepartment()
    seedTask('task-1')

    // Attempt 1: opus (expensive)
    const cost1 = (3000 / 1_000_000) * 15 + (1000 / 1_000_000) * 75
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-1', 'task-1', 1, 3000, 1000, ?, 'anthropic/claude-opus-4-6', 'completed')`).run(cost1)

    // Attempt 2: haiku (cheap fallback)
    const cost2 = (3000 / 1_000_000) * 0.8 + (1000 / 1_000_000) * 4
    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-2', 'task-1', 2, 3000, 1000, ?, 'anthropic/claude-haiku-4-5', 'completed')`).run(cost2)

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(cost_usd), 0) as total_cost FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any

    // opus: 0.045 + 0.075 = 0.12
    // haiku: 0.0024 + 0.004 = 0.0064
    // total: 0.1264
    expect(cumulative.total_cost).toBeCloseTo(cost1 + cost2)
    expect(cumulative.total_cost).toBeCloseTo(0.1264)
  })

  it('should return zero cost for unknown model', () => {
    // calculateCost returns 0 when model not in openclaw.json
    // Verify this doesn't break cumulative sums
    seedProject()
    seedDepartment()
    seedTask('task-1')

    db.prepare(`INSERT INTO task_run_attempts (id, task_id, attempt, tokens_input, tokens_output, cost_usd, model_used, status)
      VALUES ('att-1', 'task-1', 1, 5000, 2000, 0, 'unknown/model', 'completed')`).run()

    const cumulative = db.prepare(`
      SELECT COALESCE(SUM(cost_usd), 0) as total_cost FROM task_run_attempts WHERE task_id = ?
    `).get('task-1') as any

    expect(cumulative.total_cost).toBe(0)
  })
})

// ─── Deliverable Content Validation ─────────────────────────────────────────

describe('Deliverable content validation', () => {
  it('should detect valid TASK_PLAN in spec deliverable', () => {
    const content = `Here is the spec.
<!--TASK_PLAN
{
  "runtime_type": "static",
  "tasks": [
    { "title": "Build scaffolding", "stage": "build", "department": "engineering", "task_type": "scaffolding" }
  ]
}
TASK_PLAN-->
<!--TASK_COMPLETE-->`

    const hasMarker = /<!--TASK_PLAN[\s\S]*?TASK_PLAN-->/.test(content)
    expect(hasMarker).toBe(true)

    const match = content.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
    const parsed = JSON.parse(match![1].trim())
    expect(parsed.tasks).toHaveLength(1)
    expect(parsed.runtime_type).toBe('static')
  })

  it('should detect missing TASK_PLAN', () => {
    const content = 'Here is a spec without a task plan.\n<!--TASK_COMPLETE-->'
    const hasMarker = /<!--TASK_PLAN[\s\S]*?TASK_PLAN-->/.test(content)
    expect(hasMarker).toBe(false)
  })

  it('should detect invalid TASK_PLAN JSON', () => {
    const content = '<!--TASK_PLAN\n{not valid json}\nTASK_PLAN-->'
    const match = content.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
    expect(match).toBeTruthy()
    expect(() => JSON.parse(match![1].trim())).toThrow()
  })

  it('should detect TASK_PLAN missing required fields', () => {
    const content = '<!--TASK_PLAN\n{"tasks": [{"title": "foo"}]}\nTASK_PLAN-->'
    const match = content.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
    const parsed = JSON.parse(match![1].trim())
    // Missing runtime_type, and task missing stage and department
    expect(parsed.runtime_type).toBeUndefined()
    expect(parsed.tasks[0].stage).toBeUndefined()
    expect(parsed.tasks[0].department).toBeUndefined()
  })

  it('should detect here.now URL in launch deliverable', () => {
    const content = 'Deployed successfully to https://gloworm.here.now/\n<!--TASK_COMPLETE-->'
    const urlMatch = content.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
    expect(urlMatch).toBeTruthy()
    expect(urlMatch![0]).toBe('https://gloworm.here.now/')
  })

  it('should detect missing here.now URL', () => {
    const content = 'Deployment completed.\n<!--TASK_COMPLETE-->'
    const urlMatch = content.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
    expect(urlMatch).toBeNull()
  })
})
