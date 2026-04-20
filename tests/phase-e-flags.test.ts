/**
 * Phase E §12 §3 — phaseEFlags read helper.
 * Confirms defaults match the spec and CEO-set values override them.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let flags: any
let settings: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-flags-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  flags = await import('../server/services/dex/phaseEFlags.js')
  settings = await import('../server/services/dex/settingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  // Clear any dex_settings overrides for Phase E flags between tests
  const db = sqlite.getDb()
  const keys = Object.values(flags.FLAGS) as string[]
  for (const k of keys) db.prepare('DELETE FROM dex_settings WHERE key = ?').run(k)
})

describe('phaseEFlags.isEnabled — defaults', () => {
  it('tier_resolver.enabled defaults to true', () => {
    expect(flags.isEnabled(flags.FLAGS.TIER_RESOLVER_ENABLED)).toBe(true)
  })

  it('quality_floor_veto.enabled defaults to true', () => {
    expect(flags.isEnabled(flags.FLAGS.QUALITY_FLOOR_VETO_ENABLED)).toBe(true)
  })

  it('validators.enabled defaults to true', () => {
    expect(flags.isEnabled(flags.FLAGS.VALIDATORS_ENABLED)).toBe(true)
  })

  it('planner.enabled defaults to true', () => {
    expect(flags.isEnabled(flags.FLAGS.PLANNER_ENABLED)).toBe(true)
  })

  it('autonomy_json.enabled defaults to false (off initially)', () => {
    expect(flags.isEnabled(flags.FLAGS.AUTONOMY_JSON_ENABLED)).toBe(false)
  })

  it('readme_rule.new defaults to true', () => {
    expect(flags.isEnabled(flags.FLAGS.README_RULE_NEW)).toBe(true)
  })

  it('unknown flag returns false (fail-closed)', () => {
    expect(flags.isEnabled('phase_e.made_up_flag')).toBe(false)
  })
})

describe('phaseEFlags.isEnabled — CEO overrides', () => {
  it('CEO-set false overrides default true', () => {
    settings.set(flags.FLAGS.TIER_RESOLVER_ENABLED, false)
    expect(flags.isEnabled(flags.FLAGS.TIER_RESOLVER_ENABLED)).toBe(false)
  })

  it('CEO-set true overrides default false', () => {
    settings.set(flags.FLAGS.AUTONOMY_JSON_ENABLED, true)
    expect(flags.isEnabled(flags.FLAGS.AUTONOMY_JSON_ENABLED)).toBe(true)
  })
})

describe('phaseEFlags.getDefault', () => {
  it('returns the documented default', () => {
    expect(flags.getDefault(flags.FLAGS.TIER_RESOLVER_ENABLED)).toBe(true)
    expect(flags.getDefault(flags.FLAGS.AUTONOMY_JSON_ENABLED)).toBe(false)
  })

  it('returns undefined for unknown flags', () => {
    expect(flags.getDefault('phase_e.nope')).toBeUndefined()
  })
})
