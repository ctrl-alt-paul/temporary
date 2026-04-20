/**
 * Regression: evalStalledTask must compare dates with datetime() so the
 * SQLite-stored 'YYYY-MM-DD HH:MM:SS' format aligns with the JS ISO
 * ('YYYY-MM-DDTHH:MM:SS.sssZ') cutoff. Before the fix, space < T meant
 * every in_progress task looked older than the cutoff — the stalled_task
 * monitor fired every 30s for a brand-new task on Gloworm 2.1.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let monitorService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-stalled-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  sqlite.getDb().pragma('foreign_keys = OFF')
  monitorService = await import('../server/services/dex/monitorService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM dex_monitors').run()
  db.prepare(`INSERT INTO projects (id, name, stage) VALUES ('p-st', 'Stalled Test', 'build')`).run()
})

function insertTaskWithUpdatedAt(id: string, status: string, updatedAt: string) {
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type, created_at, updated_at)
    VALUES (?, 'p-st', 'engineering', ?, 'build', ?, 'medium', 'feature', ?, ?)
  `).run(id, `Task ${id}`, status, updatedAt, updatedAt)
}

describe('stalled_task monitor — datetime format compatibility', () => {
  it('does not match a freshly updated in_progress task', async () => {
    // SQLite's default datetime() format is 'YYYY-MM-DD HH:MM:SS'.
    const now = new Date()
    const nowSql = now.toISOString().replace('T', ' ').slice(0, 19)
    insertTaskWithUpdatedAt('t-fresh', 'in_progress', nowSql)

    const monitor = monitorService.create({
      kind: 'stalled_task',
      project_id: 'p-st',
      condition: { stall_minutes: 60 },
      action: { type: 'invoke_tool', tool: 'send_notification', input: { message: 'stalled' } },
      fires_on: 'every_match',
    })
    const matched = await monitorService.__test__?.evalCondition?.(monitor) ?? null
    // Smoke: run evaluate via tick — monitor shouldn't have fired
    await monitorService.tick()
    const row = sqlite.getDb().prepare('SELECT fire_count FROM dex_monitors WHERE id = ?').get(monitor.id)
    expect(row.fire_count).toBe(0)
    if (matched !== null) expect(matched).toBe(false)
  })

  it('matches when the task has genuinely been stalled past the threshold', async () => {
    // 2 hours ago — well past the 60m threshold.
    const stale = new Date(Date.now() - 2 * 60 * 60 * 1000)
    const staleSql = stale.toISOString().replace('T', ' ').slice(0, 19)
    insertTaskWithUpdatedAt('t-stale', 'in_progress', staleSql)

    const monitor = monitorService.create({
      kind: 'stalled_task',
      project_id: 'p-st',
      condition: { stall_minutes: 60 },
      action: { type: 'invoke_tool', tool: 'send_notification', input: { message: 'stalled' } },
      fires_on: 'once',
    })
    await monitorService.tick()
    const row = sqlite.getDb().prepare('SELECT fire_count, status FROM dex_monitors WHERE id = ?').get(monitor.id)
    expect(row.fire_count).toBe(1)
  })

  it('does not match tasks that are done/queued regardless of updated_at age', async () => {
    const old = new Date(Date.now() - 10 * 60 * 60 * 1000)
    const oldSql = old.toISOString().replace('T', ' ').slice(0, 19)
    insertTaskWithUpdatedAt('t-done', 'done', oldSql)
    insertTaskWithUpdatedAt('t-queued', 'queued', oldSql)

    const monitor = monitorService.create({
      kind: 'stalled_task',
      project_id: 'p-st',
      condition: { stall_minutes: 60 },
      action: { type: 'invoke_tool', tool: 'send_notification', input: { message: 'stalled' } },
      fires_on: 'every_match',
    })
    await monitorService.tick()
    const row = sqlite.getDb().prepare('SELECT fire_count FROM dex_monitors WHERE id = ?').get(monitor.id)
    expect(row.fire_count).toBe(0)
  })
})
