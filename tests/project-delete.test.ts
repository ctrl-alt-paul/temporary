/**
 * Project delete — covers the two regressions surfaced 2026-04-20:
 *   1. deleteProject returned 500 (SQLITE_CONSTRAINT_FOREIGNKEY) when any of
 *      the 7 NO-ACTION FK child tables had rows (authority_rules,
 *      dex_budget_gates, dex_monitors, dex_project_notes, dex_sessions +
 *      dex_messages + session-scoped audit_log, notification_preferences,
 *      notifications). The fix cleans them in the transaction.
 *   2. The new { keepFolder, force } options on deleteProject give the UI
 *      the choice of DB-only delete + a force-through for the running-task
 *      block.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let projectService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'project-delete-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  projectService = await import('../server/services/projectService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM dex_project_notes').run()
  db.prepare('DELETE FROM dex_budget_gates').run()
  db.prepare('DELETE FROM dex_monitors').run()
  db.prepare('DELETE FROM authority_rules').run()
  db.prepare('DELETE FROM notifications').run()
  db.prepare('DELETE FROM notification_preferences').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
})

function seedProject(id: string, projectPath: string | null = null) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status, path) VALUES (?, ?, 'spec', 'active', ?)",
  ).run(id, `Project ${id}`, projectPath)
}

describe('deleteProject — FK 500 regression', () => {
  it('deletes a project that has rows in every NO-ACTION FK child table', () => {
    seedProject('pFull')
    const db = sqlite.getDb()

    // Seed one row in every NO-ACTION child table so the old code path
    // would have hit SQLITE_CONSTRAINT_FOREIGNKEY.
    db.prepare("INSERT INTO authority_rules (id, scope, project_id, role, action, resolution, rationale, created_by) VALUES (?, 'project', ?, 'dex', 'approve_gate', 'auto', 'test', 'seed')").run('ar1', 'pFull')
    db.prepare("INSERT INTO dex_budget_gates (id, scope, project_id, dimension, period, limit_value) VALUES (?, 'project', ?, 'cost', 'day', 10)").run('bg1', 'pFull')
    db.prepare("INSERT INTO dex_monitors (id, kind, project_id, condition_json, action_json) VALUES (?, 'project_completion', ?, '{}', '{}')").run('mon1', 'pFull')
    db.prepare("INSERT INTO dex_project_notes (id, project_id, body) VALUES (?, ?, 'note')").run('note1', 'pFull')
    db.prepare("INSERT INTO notification_preferences (id, scope, project_id, channels_json) VALUES (?, 'project', ?, '[\"app\"]')").run('pref1', 'pFull')
    db.prepare("INSERT INTO notifications (id, event_type, severity, title, body, project_id) VALUES (?, 'test.event', 'info', 'hi', 'body', ?)").run('notif1', 'pFull')

    // dex_sessions + dex_messages + session-scoped audit_log — the trickiest
    // case, because dex_messages and audit_log have NO-ACTION FK to
    // dex_sessions, so session deletion itself would fail if we miss these.
    db.prepare("INSERT INTO dex_sessions (id, project_id, type) VALUES (?, ?, 'project')").run('sess1', 'pFull')
    db.prepare("INSERT INTO dex_messages (id, session_id, role, body) VALUES (?, ?, 'ceo', 'hello')").run('msg1', 'sess1')
    db.prepare("INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, session_id, message) VALUES (?, 'TEST', 'project', ?, ?, ?, 'session audit')").run('aud1', 'pFull', 'pFull', 'sess1')

    const result = projectService.deleteProject('pFull')
    expect(result.ok).toBe(true)
    expect(result.projectName).toBe('Project pFull')

    // Everything scoped to the project should be gone.
    expect(db.prepare("SELECT COUNT(*) as n FROM projects WHERE id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM authority_rules WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM dex_budget_gates WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM dex_monitors WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM dex_project_notes WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM notifications WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM notification_preferences WHERE project_id = 'pFull'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM dex_sessions WHERE id = 'sess1'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM dex_messages WHERE id = 'msg1'").get().n).toBe(0)
    expect(db.prepare("SELECT COUNT(*) as n FROM audit_log WHERE id = 'aud1'").get().n).toBe(0)
  })
})

describe('deleteProject — keepFolder + force options', () => {
  it('removes the project folder from disk by default', () => {
    const folder = join(tmpDir, 'proj-remove')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'README.md'), 'hi')
    expect(existsSync(folder)).toBe(true)

    seedProject('pRemove', folder)
    const result = projectService.deleteProject('pRemove')

    expect(result.ok).toBe(true)
    expect(result.folderRemoved).toBe(true)
    expect(existsSync(folder)).toBe(false)
  })

  it('preserves the project folder when keepFolder=true (DB-only)', () => {
    const folder = join(tmpDir, 'proj-keep')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'README.md'), 'hi')

    seedProject('pKeep', folder)
    const result = projectService.deleteProject('pKeep', { keepFolder: true })

    expect(result.ok).toBe(true)
    expect(result.folderRemoved).toBe(false)
    expect(existsSync(folder)).toBe(true)
    expect(existsSync(join(folder, 'README.md'))).toBe(true)

    // DB row still gone
    expect(sqlite.getDb().prepare("SELECT COUNT(*) as n FROM projects WHERE id = 'pKeep'").get().n).toBe(0)

    // Clean up the folder manually since the test bypassed disk removal.
    rmSync(folder, { recursive: true, force: true })
  })

  it('blocks when a task is running and surfaces runningTasks count', () => {
    seedProject('pBlock')
    sqlite.getDb().prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, 'engineering', 'Running task', 'build', 'in_progress', 'medium', 'feature')",
    ).run('t-running', 'pBlock')

    const result = projectService.deleteProject('pBlock')
    expect(result.ok).toBe(false)
    expect(result.runningTasks).toBe(1)
    expect(result.reason).toMatch(/1 task/)

    // Project still in DB
    expect(sqlite.getDb().prepare("SELECT COUNT(*) as n FROM projects WHERE id = 'pBlock'").get().n).toBe(1)
  })

  it('force=true bypasses the running-task block', () => {
    seedProject('pForce')
    sqlite.getDb().prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, 'engineering', 'Running task', 'build', 'in_progress', 'medium', 'feature')",
    ).run('t-running-2', 'pForce')

    const result = projectService.deleteProject('pForce', { force: true })
    expect(result.ok).toBe(true)
    expect(result.forced).toBe(true)
    expect(sqlite.getDb().prepare("SELECT COUNT(*) as n FROM projects WHERE id = 'pForce'").get().n).toBe(0)
  })
})
