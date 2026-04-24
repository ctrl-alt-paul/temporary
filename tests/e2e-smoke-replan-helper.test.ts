/**
 * Phase 3a smoke-race fix — maybeReplanAfterAdvance helper tests.
 *
 * The helper fires applySmokePins + the caller-supplied replanFn exactly
 * once per (fromStage → toStage) gate transition, keyed on its own
 * replanFiredFor Set so the harness's gatesAdvanced writes can't regress
 * it. Stubs the applyPinsFn + replanFn params so the tests run without
 * the full smoke toolbelt.
 *
 * L10 addition: regression case for the smoke-side replanRemaining lift.
 * The new proposeAndApproveReplan helper (dex/replanService.js) is
 * parameterised on `statuses`; smoke passes ['queued','blocked'] where
 * reconcile uses ['queued']. A blocked task without a wq row must still
 * trigger a replan on the smoke side, or predecessor-blocked tasks
 * waiting on a prior stage won't recover.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

const invokeMock = vi.fn()

vi.mock('../server/services/dex/toolbelt.js', () => ({
  invoke: invokeMock,
}))

let sqlite: any
let e2eSmoke: any
let replan: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3a-replan-helper-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  e2eSmoke = await import('../server/services/dex/e2eSmokeService.js')
  replan = await import('../server/services/dex/replanService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  invokeMock.mockReset()
})

function seedProject(id: string, stage: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status) VALUES (?, ?, ?, 'active')",
  ).run(id, `Project ${id}`, stage)
}

describe('maybeReplanAfterAdvance', () => {
  it('first-poll initialiser: lastObservedStage=null returns {advanced:false, currentStage}', async () => {
    seedProject('pInit', 'spec')
    const replanFiredFor = new Set<string>()
    const applyPinsFn = vi.fn()
    const replanFn = vi.fn(async () => {})

    const result = await e2eSmoke.maybeReplanAfterAdvance({
      projectId: 'pInit',
      lastObservedStage: null,
      replanFiredFor,
      applyPinsFn,
      replanFn,
    })

    expect(result.advanced).toBe(false)
    expect(result.currentStage).toBe('spec')
    expect(applyPinsFn).not.toHaveBeenCalled()
    expect(replanFn).not.toHaveBeenCalled()
    expect(replanFiredFor.size).toBe(0)
  })

  it('no change: same stage → {advanced:false}, stubs NOT called', async () => {
    seedProject('pSame', 'spec')
    const replanFiredFor = new Set<string>()
    const applyPinsFn = vi.fn()
    const replanFn = vi.fn(async () => {})

    const result = await e2eSmoke.maybeReplanAfterAdvance({
      projectId: 'pSame',
      lastObservedStage: 'spec',
      replanFiredFor,
      applyPinsFn,
      replanFn,
    })

    expect(result.advanced).toBe(false)
    expect(result.currentStage).toBe('spec')
    expect(applyPinsFn).not.toHaveBeenCalled()
    expect(replanFn).not.toHaveBeenCalled()
  })

  it('advance detected: project flipped spec → design, stubs called once, replanFiredFor.has(spec)', async () => {
    seedProject('pAdv', 'design')
    const replanFiredFor = new Set<string>()
    const applyPinsFn = vi.fn()
    const replanFn = vi.fn(async () => {})

    const result = await e2eSmoke.maybeReplanAfterAdvance({
      projectId: 'pAdv',
      lastObservedStage: 'spec',
      replanFiredFor,
      applyPinsFn,
      replanFn,
    })

    expect(result.advanced).toBe(true)
    expect(result.fromStage).toBe('spec')
    expect(result.currentStage).toBe('design')
    expect(applyPinsFn).toHaveBeenCalledTimes(1)
    expect(applyPinsFn).toHaveBeenCalledWith('pAdv')
    expect(replanFn).toHaveBeenCalledTimes(1)
    expect(replanFn).toHaveBeenCalledWith('pAdv')
    expect(replanFiredFor.has('spec')).toBe(true)
  })

  it('dedup: second call with replanFiredFor already containing fromStage → no-op', async () => {
    seedProject('pDedup', 'design')
    const replanFiredFor = new Set<string>(['spec'])
    const applyPinsFn = vi.fn()
    const replanFn = vi.fn(async () => {})

    const result = await e2eSmoke.maybeReplanAfterAdvance({
      projectId: 'pDedup',
      lastObservedStage: 'spec',
      replanFiredFor,
      applyPinsFn,
      replanFn,
    })

    expect(result.advanced).toBe(false)
    expect(result.currentStage).toBe('design')
    expect(applyPinsFn).not.toHaveBeenCalled()
    expect(replanFn).not.toHaveBeenCalled()
  })

  it('ghost project: unknown projectId → {advanced:false, currentStage:null}, no throw', async () => {
    const replanFiredFor = new Set<string>()
    const applyPinsFn = vi.fn()
    const replanFn = vi.fn(async () => {})

    const result = await e2eSmoke.maybeReplanAfterAdvance({
      projectId: 'ghost',
      lastObservedStage: 'spec',
      replanFiredFor,
      applyPinsFn,
      replanFn,
    })

    expect(result.advanced).toBe(false)
    expect(result.currentStage).toBe(null)
    expect(applyPinsFn).not.toHaveBeenCalled()
    expect(replanFn).not.toHaveBeenCalled()
    expect(replanFiredFor.size).toBe(0)
  })
})

// ─── L10 regression: smoke's broader status filter ─────────────────────────

function seedTask(opts: { projectId: string; status: string }) {
  const id = randomUUID()
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, 'build', ?, 'medium', 'feature')
  `).run(id, opts.projectId, `Task ${id.slice(0, 6)}`, opts.status)
  return id
}

describe("smoke replanFn (statuses: ['queued','blocked']) — L10 regression", () => {
  it('fires propose_plan on a blocked-only seed', async () => {
    seedProject('pBlocked', 'build')
    seedTask({ projectId: 'pBlocked', status: 'blocked' })
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-b', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })

    const result = await replan.proposeAndApproveReplan('pBlocked', {
      actor: 'e2e-smoke',
      mode: 'autonomous',
      statuses: ['queued', 'blocked'],
    })

    expect(result.ok).toBe(true)
    expect(result.plan_id).toBe('plan-b')
    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
    expect(invokeMock.mock.calls[1][0]).toBe('decide_plan')
  })

  it('reconcile-style default statuses do NOT fire on the same blocked seed', async () => {
    seedProject('pBlocked', 'build')
    seedTask({ projectId: 'pBlocked', status: 'blocked' })

    const result = await replan.proposeAndApproveReplan('pBlocked', {
      actor: 'dex-reconcile',
      mode: 'autonomous',
      // No statuses → defaults to ['queued']
    })

    expect(result).toEqual({ ok: true, reason: 'no_orphans', rows: 0 })
    expect(invokeMock).not.toHaveBeenCalled()
  })
})
