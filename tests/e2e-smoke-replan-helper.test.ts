/**
 * Phase 3a smoke-race fix — maybeReplanAfterAdvance helper tests.
 *
 * The helper fires applySmokePins + replanRemaining exactly once per
 * (fromStage → toStage) gate transition, keyed on its own replanFiredFor
 * Set so the harness's gatesAdvanced writes can't regress it. Stubs the
 * applyPinsFn + replanFn params so the tests run without the full smoke
 * toolbelt.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let e2eSmoke: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phase3a-replan-helper-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  e2eSmoke = await import('../server/services/dex/e2eSmokeService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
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
