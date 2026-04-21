/**
 * L7 regression: e2eSmokeService.writeReport now writes into the smoke
 * project's own docs/smoke-reports/, not process.cwd().
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { existsSync, mkdtempSync, rmSync, readFileSync, readdirSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let smoke: any
let tmpRoot: string
let projectDir: string

beforeAll(async () => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'l7-smoke-write-'))
  projectDir = join(tmpRoot, 'smoke-project')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpRoot, 'test.db'), MIGRATIONS_DIR)
  smoke = await import('../server/services/dex/e2eSmokeService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
})

describe('writeReport write location — #009 (L7)', () => {
  it('writes the smoke report into the smoke project directory, not process.cwd()', () => {
    const db = sqlite.getDb()
    const projectId = 'p-smoke-l7-ok'
    db.prepare("INSERT INTO projects (id, name, path, stage, status) VALUES (?, 'smoke', ?, 'build', 'active')").run(projectId, projectDir)

    const reportPath = smoke.writeReport({
      runId: 'run-l7-ok',
      projectId,
      runStart: Date.now() - 60_000,
      outcome: 'ok',
      totalCost: 0.0123,
      extra: {},
    })

    expect(reportPath).not.toBeNull()
    expect(reportPath.startsWith(join(projectDir, 'docs', 'smoke-reports'))).toBe(true)
    expect(existsSync(reportPath)).toBe(true)
    const body = readFileSync(reportPath, 'utf8')
    expect(body).toContain(projectId)
  })

  it('returns null when the project has no path — no file written', () => {
    const db = sqlite.getDb()
    const projectId = 'p-smoke-l7-nopath'
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES (?, 'smoke-nopath', 'build', 'active')").run(projectId)

    const reportPath = smoke.writeReport({
      runId: 'run-l7-nopath',
      projectId,
      runStart: Date.now(),
      outcome: 'ok',
      totalCost: 0,
      extra: {},
    })

    expect(reportPath).toBeNull()
  })

  it('returns null when the project does not exist', () => {
    const reportPath = smoke.writeReport({
      runId: 'run-l7-missing',
      projectId: 'p-does-not-exist',
      runStart: Date.now(),
      outcome: 'ok',
      totalCost: 0,
      extra: {},
    })
    expect(reportPath).toBeNull()
  })
})
