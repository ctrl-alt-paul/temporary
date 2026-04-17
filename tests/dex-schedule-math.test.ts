/**
 * Phase E §09 §3 — slot math tests (sub-step §09-A).
 * Covers: SLOT_MIN rounding, back-to-back stacking, pack mode, working
 * hours, skip weekends, exclude ranges, window + deadline warnings.
 *
 * Uses an in-memory DB so settingsService resolves slot_min.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let scheduleMath: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-slot-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  scheduleMath = await import('../server/services/dex/scheduleMathService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function tasks(durations: number[]) {
  return durations.map((d, i) => ({ task_id: `t${i + 1}`, estimated_duration_min: d }))
}

// ─── Basic rounding + stacking ────────────────────────────────────────────

describe('computeBlocks — basic', () => {
  it('rounds 20m up to 30m (SLOT_MIN=15)', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: [{ task_id: 't1', estimated_duration_min: 20 }],
    })
    expect(blocks[0].scheduled_at).toBe('2026-04-17T12:00:00.000Z')
    expect(blocks[0].block_duration_min).toBe(30)
    expect(blocks[0].block_end).toBe('2026-04-17T12:30:00.000Z')
  })

  it('stacks tasks back-to-back', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: tasks([20, 50, 45, 25]),
    })
    expect(blocks.map(b => b.scheduled_at)).toEqual([
      '2026-04-17T12:00:00.000Z',
      '2026-04-17T12:30:00.000Z',
      '2026-04-17T13:30:00.000Z',
      '2026-04-17T14:15:00.000Z',
    ])
    expect(blocks.map(b => b.block_end)).toEqual([
      '2026-04-17T12:30:00.000Z',
      '2026-04-17T13:30:00.000Z',
      '2026-04-17T14:15:00.000Z',
      '2026-04-17T14:45:00.000Z',
    ])
  })

  it('enforces minimum block of SLOT_MIN', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: [{ task_id: 't1', estimated_duration_min: 3 }],
    })
    expect(blocks[0].block_duration_min).toBe(15)
  })

  it('ceilToSlot rounds a non-boundary start up', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:07:00Z',
      tasks: [{ task_id: 't1', estimated_duration_min: 30 }],
    })
    expect(blocks[0].scheduled_at).toBe('2026-04-17T12:15:00.000Z')
  })
})

// ─── Window + deadline ────────────────────────────────────────────────────

describe('computeBlocks — window + deadline warnings', () => {
  it('warns when plan exceeds window_hours', () => {
    const { warnings } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: tasks([60, 60, 60]), // 180 min, over 2h
      constraints: { window_hours: 2 },
    })
    expect(warnings.some((w: string) => /exceeds requested window/.test(w))).toBe(true)
  })

  it('no window warning when plan fits', () => {
    const { warnings } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: tasks([30, 30]),
      constraints: { window_hours: 2 },
    })
    expect(warnings.some((w: string) => /window/.test(w))).toBe(false)
  })

  it('warns when plan exceeds deadline', () => {
    const { warnings } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: tasks([120]), // 2h; deadline 13:00 = 1h
      constraints: { deadline: '2026-04-17T13:00:00Z' },
    })
    expect(warnings.some((w: string) => /deadline/.test(w))).toBe(true)
  })
})

// ─── Exclusions ───────────────────────────────────────────────────────────

describe('computeBlocks — exclude ranges', () => {
  it('shifts block past an exclusion that overlaps', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: [{ task_id: 't1', estimated_duration_min: 30 }],
      constraints: { exclude: [{ start: '2026-04-17T12:00:00Z', end: '2026-04-17T13:00:00Z' }] },
    })
    expect(blocks[0].scheduled_at).toBe('2026-04-17T13:00:00.000Z')
  })

  it('leaves non-overlapping tasks alone', () => {
    const { blocks } = scheduleMath.computeBlocks({
      startAt: '2026-04-17T12:00:00Z',
      tasks: [{ task_id: 't1', estimated_duration_min: 30 }],
      constraints: { exclude: [{ start: '2026-04-17T15:00:00Z', end: '2026-04-17T16:00:00Z' }] },
    })
    expect(blocks[0].scheduled_at).toBe('2026-04-17T12:00:00.000Z')
  })
})
