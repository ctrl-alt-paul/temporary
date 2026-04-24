/**
 * Phase E §04 — plan-lifecycle Dex tools (sub-step J).
 * Verifies each tool's shape + dispatch path without booting the full
 * toolbelt. For each tool: validateInput + dispatch + captureAfter +
 * compensating_action shape.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let toolRegistry: any
let sessionService: any
let tmpDir: string
let dbPath: string
let sessionId: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-plantools-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  const ac = await import('../server/services/agentConfigService.js')
  ac.loadAll()
  toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
  sessionService = await import('../server/services/dex/sessionService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  // Disable FKs for cleanup so we don't have to sequence every child table
  // (audit_log references dex_sessions + projects + parent_action_id, etc).
  db.prepare('PRAGMA foreign_keys = OFF').run()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('PRAGMA foreign_keys = ON').run()
  const session = sessionService.ensureGlobalSession()
  sessionId = session.id
}

function insertProject(id: string) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)',
  ).run(id, `Project ${id}`, 'build')
}

function insertTask(id: string, projectId: string) {
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, 'build', 'queued', 'medium', 'feature')
  `).run(id, projectId, `Task ${id}`)
}

const tool = (name: string) => toolRegistry.findTool(name)

beforeEach(() => resetWorld())

// ─── Registry sanity ──────────────────────────────────────────────────────

describe('plan tools — registry', () => {
  it('all 9 tools are registered', () => {
    const expected = ['plan_project_schedule', 'propose_plan', 'feasibility_check', 'decide_plan', 'pause_project', 'resume_project', 'reschedule_plan', 'create_time_block', 'cancel_plan']
    for (const name of expected) {
      expect(tool(name), `missing tool ${name}`).toBeDefined()
    }
  })

  it('all plan tools are grouped under capability_group=planning', () => {
    const names = ['plan_project_schedule', 'propose_plan', 'feasibility_check', 'decide_plan', 'pause_project', 'resume_project', 'reschedule_plan', 'create_time_block', 'cancel_plan']
    for (const n of names) {
      expect(tool(n).capability_group).toBe('planning')
    }
  })
})

// ─── create_time_block ────────────────────────────────────────────────────

describe('create_time_block', () => {
  it('requires start + end + title', () => {
    const t = tool('create_time_block')
    expect(t.validateInput({}).ok).toBe(false)
    expect(t.validateInput({ start: '2026-04-17T12:00:00Z' }).ok).toBe(false)
    expect(t.validateInput({ start: '2026-04-17T12:00:00Z', end: '2026-04-17T14:00:00Z', title: 'Focus' }).ok).toBe(true)
  })

  it('rejects end <= start', () => {
    const t = tool('create_time_block')
    expect(t.validateInput({ start: '2026-04-17T14:00:00Z', end: '2026-04-17T12:00:00Z', title: 'X' }).ok).toBe(false)
  })

  it('creates a work_queue row with type=block', async () => {
    const row = await tool('create_time_block').dispatch(
      { start: '2026-04-17T12:00:00Z', end: '2026-04-17T14:00:00Z', title: 'Focus block' },
      { actor: 'ceo' },
    )
    expect(row.type).toBe('block')
    expect(row.scheduled_at).toBe('2026-04-17T12:00:00Z')
    expect(row.estimated_duration_min).toBe(120)
  })

  it('scheduler getDueJobs skips type=block rows', async () => {
    // Insert a type='block' row directly via the service
    await tool('create_time_block').dispatch(
      { start: new Date(Date.now() - 60_000).toISOString(), end: new Date(Date.now() + 60_000).toISOString(), title: 'Now-ish block' },
      { actor: 'ceo' },
    )
    const workQueueService = await import('../server/services/workQueueService.js')
    const due = workQueueService.getDueJobs(new Date().toISOString())
    expect(due.some((j: any) => j.type === 'block')).toBe(false)
  })

  it('compensating action stops the block', () => {
    const comp = tool('create_time_block').compensating_action({}, { id: 'blk-1' })
    expect(comp.type).toBe('invoke_tool')
    expect(comp.tool).toBe('stop_job')
  })
})

// ─── plan_project_schedule ────────────────────────────────────────────────

describe('plan_project_schedule', () => {
  it('requires project_id + start_at', () => {
    const t = tool('plan_project_schedule')
    expect(t.validateInput({}).ok).toBe(false)
    expect(t.validateInput({ project_id: 'x' }).ok).toBe(false)
    expect(t.validateInput({ project_id: 'x', start_at: '2026-04-17T12:00:00Z' }).ok).toBe(true)
  })

  it('produces a plan with scheduled_at + block_end on each task', async () => {
    insertProject('pPS1')
    insertTask('ps1', 'pPS1')
    insertTask('ps2', 'pPS1')
    sqlite.getDb().prepare('UPDATE tasks SET estimated_duration_min = 20 WHERE id = ?').run('ps1')
    sqlite.getDb().prepare('UPDATE tasks SET estimated_duration_min = 30 WHERE id = ?').run('ps2')

    const plan = await tool('plan_project_schedule').dispatch(
      {
        project_id: 'pPS1',
        start_at: '2026-04-17T12:00:00Z',
        window_hours: 2,
      },
      { actor: 'dex', sessionId },
    )
    expect(plan.tasks).toHaveLength(2)
    expect(plan.tasks[0].scheduled_at).toBe('2026-04-17T12:00:00.000Z')
    expect(plan.tasks[0].block_end).toBe('2026-04-17T12:30:00.000Z')
    expect(plan.tasks[1].scheduled_at).toBe('2026-04-17T12:30:00.000Z')
  })

  it('window warning surfaces as a risk', async () => {
    insertProject('pPS2')
    insertTask('ps3', 'pPS2')
    sqlite.getDb().prepare('UPDATE tasks SET estimated_duration_min = 120 WHERE id = ?').run('ps3')
    const plan = await tool('plan_project_schedule').dispatch(
      { project_id: 'pPS2', start_at: '2026-04-17T12:00:00Z', window_hours: 1 },
      { actor: 'dex', sessionId },
    )
    expect(plan.risks.some((r: string) => /window/i.test(r))).toBe(true)
  })

  it('compensating action cancels the plan', () => {
    const comp = tool('plan_project_schedule').compensating_action({}, { id: 'plan-xyz' })
    expect(comp.type).toBe('invoke_tool')
    expect(comp.tool).toBe('decide_plan')
    expect(comp.input.action).toBe('cancel')
  })
})

// ─── propose_plan ─────────────────────────────────────────────────────────

describe('propose_plan', () => {
  it('validates required fields', () => {
    const t = tool('propose_plan')
    expect(t.validateInput({}).ok).toBe(false)
    expect(t.validateInput({ kind: 'completion' }).ok).toBe(false)
    expect(t.validateInput({ kind: 'completion', intent: { intent: 'x' } }).ok).toBe(true)
  })

  it('dispatch creates a plan + posts to chat', async () => {
    insertProject('pT1')
    insertTask('t1', 'pT1')
    const result = await tool('propose_plan').dispatch(
      {
        kind: 'completion',
        project_id: 'pT1',
        intent: { intent: 'complete_project', params: {} },
      },
      { actor: 'dex', sessionId },
    )
    expect(result.id).toBeTruthy()
    expect(result.kind).toBe('completion')
    const msg = sqlite.getDb().prepare('SELECT * FROM dex_messages WHERE plan_id = ?').get(result.id)
    expect(msg).toBeDefined()
  })

  it('compensating action cancels the plan', () => {
    const comp = tool('propose_plan').compensating_action({}, { id: 'plan-123' })
    expect(comp.type).toBe('invoke_tool')
    expect(comp.tool).toBe('decide_plan')
    expect(comp.input).toEqual({ plan_id: 'plan-123', action: 'cancel' })
  })
})

// ─── feasibility_check ────────────────────────────────────────────────────

describe('feasibility_check', () => {
  it('produces a kind=feasibility plan without approve options', async () => {
    insertProject('pT2')
    insertTask('t2', 'pT2')
    const result = await tool('feasibility_check').dispatch(
      { project_id: 'pT2' },
      { actor: 'dex', sessionId },
    )
    expect(result.kind).toBe('feasibility')
    expect(result.options.map((o: any) => o.action)).not.toContain('approve_execute')
  })

  it('compensating action is a no-op', () => {
    const comp = tool('feasibility_check').compensating_action()
    expect(comp.type).toBe('none')
  })
})

// ─── decide_plan ──────────────────────────────────────────────────────────

describe('decide_plan', () => {
  it('approve_execute materialises + compensation points to cancel_plan', async () => {
    insertProject('pT3')
    insertTask('t3', 'pT3')
    const plan = await tool('propose_plan').dispatch(
      { kind: 'completion', project_id: 'pT3', intent: { intent: 'complete_project', params: {} } },
      { actor: 'dex', sessionId },
    )
    const result = await tool('decide_plan').dispatch({ plan_id: plan.id, action: 'approve_execute' })
    expect(result.status).toBe('approved')
    // Work_queue row created
    const n = sqlite.getDb().prepare('SELECT COUNT(*) as n FROM work_queue WHERE plan_id = ?').get(plan.id).n
    expect(n).toBe(1)
    // Compensation
    const comp = tool('decide_plan').compensating_action({ plan_id: plan.id, action: 'approve_execute' })
    expect(comp.tool).toBe('cancel_plan')
  })

  it('cancel action compensation is none', () => {
    const comp = tool('decide_plan').compensating_action({ plan_id: 'p', action: 'cancel' })
    expect(comp.type).toBe('none')
  })
})

// ─── pause_project / resume_project ───────────────────────────────────────

describe('pause_project + resume_project', () => {
  it('pause → resume round-trips', async () => {
    insertProject('pT4')
    insertTask('t4', 'pT4')
    const plan = await tool('propose_plan').dispatch(
      { kind: 'completion', project_id: 'pT4', intent: { intent: 'complete_project', params: {} } },
      { actor: 'dex', sessionId },
    )
    await tool('decide_plan').dispatch({ plan_id: plan.id, action: 'approve_execute' })

    const p = await tool('pause_project').dispatch({ project_id: 'pT4' }, { actor: 'ceo' })
    expect(p.status).toBe('paused')
    expect(p.rows).toBe(1)

    const r = await tool('resume_project').dispatch({ project_id: 'pT4' }, { actor: 'ceo' })
    expect(r.status).toBe('resumed')
    expect(r.rows).toBe(1)
  })

  it('compensations are each other', () => {
    const pauseComp = tool('pause_project').compensating_action({ project_id: 'X' })
    expect(pauseComp.tool).toBe('resume_project')
    const resumeComp = tool('resume_project').compensating_action({ project_id: 'X' })
    expect(resumeComp.tool).toBe('pause_project')
  })
})

// ─── start_pipeline governance guard ─────────────────────────────────────

describe('start_pipeline — refuses when an active plan owns the project', () => {
  it('validateInput returns ok=false when the project has queued/scheduled plan rows', async () => {
    insertProject('pSP1')
    insertTask('sp1', 'pSP1')
    const plan = await tool('propose_plan').dispatch(
      { kind: 'completion', project_id: 'pSP1', intent: { intent: 'complete_project', params: {} } },
      { actor: 'dex', sessionId },
    )
    await tool('decide_plan').dispatch({ plan_id: plan.id, action: 'approve_execute' })
    const startPipeline = tool('start_pipeline')
    const result = startPipeline.validateInput({ project_id: 'pSP1' })
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/active plan/i)
  })

  it('validateInput returns ok=true when project has no active plan rows', () => {
    insertProject('pSP2')
    const startPipeline = tool('start_pipeline')
    const result = startPipeline.validateInput({ project_id: 'pSP2' })
    expect(result.ok).toBe(true)
  })
})

// ─── cancel_plan ──────────────────────────────────────────────────────────

describe('cancel_plan', () => {
  it('danger_zone=true + requires_approval_in=[autonomous, continuous]', () => {
    const t = tool('cancel_plan')
    expect(t.danger_zone).toBe(true)
    expect(t.requires_approval_in).toContain('autonomous')
    expect(t.requires_approval_in).toContain('continuous')
  })

  it('cancels live plan rows + compensation is none', async () => {
    insertProject('pT5')
    insertTask('t5', 'pT5')
    const plan = await tool('propose_plan').dispatch(
      { kind: 'completion', project_id: 'pT5', intent: { intent: 'complete_project', params: {} } },
      { actor: 'dex', sessionId },
    )
    await tool('decide_plan').dispatch({ plan_id: plan.id, action: 'approve_execute' })
    const r = await tool('cancel_plan').dispatch({ plan_id: plan.id }, { actor: 'ceo' })
    expect(r.status).toBe('cancelled')
    expect(r.rows).toBe(1)
    const statuses = sqlite.getDb().prepare(
      'SELECT status FROM work_queue WHERE plan_id = ?',
    ).all(plan.id).map((r: any) => r.status)
    expect(statuses).toEqual(['cancelled'])
    expect(tool('cancel_plan').compensating_action().type).toBe('none')
  })
})
