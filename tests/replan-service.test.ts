/**
 * L10 — replan service primitives.
 *
 * Covers:
 *   - hasOrphanTasks / listOrphanTasks with both default (['queued']) and
 *     smoke-style (['queued','blocked']) status filters
 *   - proposeAndApproveReplan: no-orphans short-circuit; propose+approve
 *     two-call happy path; empty_plan warn-log branch; propose failure;
 *     decide failure
 *   - proposeReplanOnly: propose-only path; empty_plan warn; never calls
 *     decide_plan
 *   - cancelReplanPlan: invokes cancel_plan with correct ctx
 *
 * Toolbelt is mocked (module-level) so tests don't need the full registry.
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
let replan: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'l10-replan-service-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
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

function seedProject(id: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status) VALUES (?, ?, 'build', 'active')",
  ).run(id, `Project ${id}`)
}

function seedTask(opts: { id?: string; projectId: string; status?: string; stage?: string }) {
  const id = opts.id ?? randomUUID()
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, ?, ?, 'medium', 'feature')
  `).run(id, opts.projectId, `Task ${id.slice(0, 6)}`, opts.stage ?? 'build', opts.status ?? 'queued')
  return id
}

function seedLiveWqRow(opts: { taskId: string; projectId: string; status?: string }) {
  sqlite.getDb().prepare(`
    INSERT INTO work_queue (id, type, project_id, task_id, title, status, schedule_type)
    VALUES (?, 'task', ?, ?, ?, ?, 'immediate')
  `).run(randomUUID(), opts.projectId, opts.taskId, `Row ${opts.taskId.slice(0, 6)}`, opts.status ?? 'queued')
}

// ─── hasOrphanTasks ────────────────────────────────────────────────────────

describe('hasOrphanTasks', () => {
  it('returns false when project has no tasks', () => {
    seedProject('p1')
    expect(replan.hasOrphanTasks('p1')).toBe(false)
  })

  it('returns true for a queued task with no wq row', () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    expect(replan.hasOrphanTasks('p1')).toBe(true)
  })

  it('returns false for a queued task with a live wq row (queued)', () => {
    seedProject('p1')
    const tid = seedTask({ projectId: 'p1', status: 'queued' })
    seedLiveWqRow({ taskId: tid, projectId: 'p1', status: 'queued' })
    expect(replan.hasOrphanTasks('p1')).toBe(false)
  })

  it('returns true when wq row is cancelled (not live)', () => {
    seedProject('p1')
    const tid = seedTask({ projectId: 'p1', status: 'queued' })
    seedLiveWqRow({ taskId: tid, projectId: 'p1', status: 'cancelled' })
    expect(replan.hasOrphanTasks('p1')).toBe(true)
  })

  it('returns true when wq row is failed (not live)', () => {
    seedProject('p1')
    const tid = seedTask({ projectId: 'p1', status: 'queued' })
    seedLiveWqRow({ taskId: tid, projectId: 'p1', status: 'failed' })
    expect(replan.hasOrphanTasks('p1')).toBe(true)
  })

  it('with default statuses: returns FALSE for a blocked task without wq row', () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'blocked' })
    expect(replan.hasOrphanTasks('p1')).toBe(false)
  })

  it("with statuses ['queued','blocked']: returns TRUE for the same blocked seed", () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'blocked' })
    expect(replan.hasOrphanTasks('p1', { statuses: ['queued', 'blocked'] })).toBe(true)
  })

  it('in_progress tasks are ignored by default statuses', () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'in_progress' })
    expect(replan.hasOrphanTasks('p1')).toBe(false)
  })
})

// ─── listOrphanTasks ───────────────────────────────────────────────────────

describe('listOrphanTasks', () => {
  it('returns orphan rows ordered by created_at', () => {
    seedProject('p1')
    const a = seedTask({ projectId: 'p1', status: 'queued' })
    const b = seedTask({ projectId: 'p1', status: 'queued' })
    const rows = replan.listOrphanTasks('p1')
    expect(rows).toHaveLength(2)
    expect(rows[0].id).toBe(a)
    expect(rows[1].id).toBe(b)
    expect(rows[0]).toHaveProperty('title')
    expect(rows[0]).toHaveProperty('stage')
    expect(rows[0]).toHaveProperty('status')
  })

  it('excludes tasks with live wq rows', () => {
    seedProject('p1')
    const orph = seedTask({ projectId: 'p1', status: 'queued' })
    const live = seedTask({ projectId: 'p1', status: 'queued' })
    seedLiveWqRow({ taskId: live, projectId: 'p1', status: 'queued' })
    const rows = replan.listOrphanTasks('p1')
    expect(rows.map((r: any) => r.id)).toEqual([orph])
  })

  it('honours statuses opt — blocked-only seed visible only with broader filter', () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'blocked' })
    expect(replan.listOrphanTasks('p1')).toHaveLength(0)
    expect(replan.listOrphanTasks('p1', { statuses: ['queued', 'blocked'] })).toHaveLength(1)
  })
})

// ─── proposeAndApproveReplan ───────────────────────────────────────────────

describe('proposeAndApproveReplan', () => {
  it('no orphans → short-circuits, zero toolbelt calls', async () => {
    seedProject('p1')
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'test', mode: 'autonomous' })
    expect(result).toEqual({ ok: true, reason: 'no_orphans', rows: 0 })
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('happy path: two invokes (propose + decide), returns plan_id + rows', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-1', tasks: [{}, {}] } }) // propose
      .mockResolvedValueOnce({ ok: true, output: { rows: 2 } })                        // decide
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'test', mode: 'autonomous' })
    expect(result).toEqual({ ok: true, plan_id: 'plan-1', rows: 2 })
    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
    expect(invokeMock.mock.calls[1][0]).toBe('decide_plan')
    expect(invokeMock.mock.calls[1][1]).toEqual({ plan_id: 'plan-1', action: 'approve_execute' })
  })

  it('empty_plan branch: orphans exist but builder returned 0 tasks → warn-log + ok no-op', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { /* silence */ })
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-empty', tasks: [] } })
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'test', mode: 'autonomous' })
    expect(result).toEqual({ ok: true, reason: 'empty_plan', plan_id: 'plan-empty', rows: 0 })
    expect(invokeMock).toHaveBeenCalledTimes(1) // no decide call
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0][0]).toContain('empty_plan')
    expect(warnSpy.mock.calls[0][0]).toContain('1 orphan')
    warnSpy.mockRestore()
  })

  it('propose failure propagates reason', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock.mockResolvedValueOnce({ ok: false, error: 'validation_failed' })
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'test', mode: 'autonomous' })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('validation_failed')
    expect(invokeMock).toHaveBeenCalledTimes(1)
  })

  it('decide failure preserves plan_id', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-2', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: false, error: 'approval_queued' })
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'test', mode: 'supervised' })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('approval_queued')
    expect(result.plan_id).toBe('plan-2')
  })

  it("with statuses ['queued','blocked']: fires on a blocked-only seed", async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'blocked' })
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'plan-3', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })
    const result = await replan.proposeAndApproveReplan('p1', {
      actor: 'e2e-smoke',
      mode: 'autonomous',
      statuses: ['queued', 'blocked'],
    })
    expect(result.ok).toBe(true)
    expect(invokeMock).toHaveBeenCalledTimes(2)
  })

  it('with default statuses: same blocked-only seed is a no-op', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'blocked' })
    const result = await replan.proposeAndApproveReplan('p1', { actor: 'dex-reconcile', mode: 'autonomous' })
    expect(result).toEqual({ ok: true, reason: 'no_orphans', rows: 0 })
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('passes ctx keys through to toolbelt ctx', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock
      .mockResolvedValueOnce({ ok: true, output: { id: 'p', tasks: [{}] } })
      .mockResolvedValueOnce({ ok: true, output: { rows: 1 } })
    await replan.proposeAndApproveReplan('p1', {
      actor: 'x',
      mode: 'autonomous',
      ctx: { sessionId: 'sess-1' },
    })
    const firstCtx = invokeMock.mock.calls[0][2]
    expect(firstCtx).toMatchObject({ actor: 'x', mode: 'autonomous', projectId: 'p1', sessionId: 'sess-1' })
  })
})

// ─── proposeReplanOnly ─────────────────────────────────────────────────────

describe('proposeReplanOnly', () => {
  it('no orphans → short-circuit', async () => {
    seedProject('p1')
    const result = await replan.proposeReplanOnly('p1', { actor: 'test', mode: 'supervised' })
    expect(result).toEqual({ ok: true, reason: 'no_orphans' })
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('invokes propose_plan only, NEVER decide_plan', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-s', tasks: [{}] } })
    const result = await replan.proposeReplanOnly('p1', { actor: 'dex-reconcile', mode: 'supervised' })
    expect(result).toEqual({ ok: true, plan_id: 'plan-s', task_count: 1 })
    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(invokeMock.mock.calls[0][0]).toBe('propose_plan')
  })

  it('empty_plan warn-logs but still returns ok', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { /* silence */ })
    invokeMock.mockResolvedValueOnce({ ok: true, output: { id: 'plan-e', tasks: [] } })
    const result = await replan.proposeReplanOnly('p1', { actor: 'dex-reconcile', mode: 'supervised' })
    expect(result.ok).toBe(true)
    expect(result.task_count).toBe(0)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy.mock.calls[0][0]).toContain('propose-only empty_plan')
    warnSpy.mockRestore()
  })

  it('propose failure surfaces reason', async () => {
    seedProject('p1')
    seedTask({ projectId: 'p1', status: 'queued' })
    invokeMock.mockResolvedValueOnce({ ok: false, error: 'nope' })
    const result = await replan.proposeReplanOnly('p1', { actor: 't', mode: 'supervised' })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('nope')
  })
})

// ─── cancelReplanPlan ──────────────────────────────────────────────────────

describe('cancelReplanPlan', () => {
  it('invokes cancel_plan with correct plan_id + ctx', async () => {
    invokeMock.mockResolvedValueOnce({ ok: true, output: { status: 'cancelled', rows: 3 } })
    const result = await replan.cancelReplanPlan('plan-9', { actor: 'dex', mode: 'autonomous', projectId: 'p1' })
    expect(result.ok).toBe(true)
    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(invokeMock.mock.calls[0][0]).toBe('cancel_plan')
    expect(invokeMock.mock.calls[0][1]).toEqual({ plan_id: 'plan-9' })
    expect(invokeMock.mock.calls[0][2]).toMatchObject({ actor: 'dex', mode: 'autonomous', projectId: 'p1' })
  })

  it('defaults actor/mode when omitted', async () => {
    invokeMock.mockResolvedValueOnce({ ok: true })
    await replan.cancelReplanPlan('plan-10')
    expect(invokeMock.mock.calls[0][2]).toMatchObject({ actor: 'dex', mode: 'autonomous' })
  })
})
