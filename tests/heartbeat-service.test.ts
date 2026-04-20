/**
 * Slice L2 — heartbeatService split + concern #005 stop-gap.
 *
 * Covers the public surface (start/stop/sleep/wake/getState/clearScaffoldBackoff)
 * and the new dedup window inside emitHeartbeatNote (concern #005 stop-gap).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let heartbeat: any
let tmpDir: string

async function flushDynamicWrites() {
  // emitHeartbeatNote uses dynamic imports + .then() to write to memory and
  // dex_session — give the microtask + macrotask queues a few ticks to settle
  // before asserting on DB state.
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
  await new Promise((resolve) => setTimeout(resolve, 50))
}

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'slice-l2-heartbeat-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  sqlite.getDb().pragma('foreign_keys = OFF')
  heartbeat = await import('../server/services/dex/heartbeatService.js')
})

afterAll(() => {
  try { heartbeat.stop() } catch { /* ignore */ }
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM dex_settings').run()
  heartbeat.__test__.resetEmitDedup()
})

function insertProject(id: string) {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage, dex_autonomy_mode) VALUES (?, ?, 'build', 'manual')`,
  ).run(id, `Project ${id}`)
}

function insertProjectSession(projectId: string) {
  const id = `sess-${projectId}`
  sqlite.getDb().prepare(
    `INSERT INTO dex_sessions (id, type, project_id, title, archived, started_at)
     VALUES (?, 'project', ?, 'Project session', 0, datetime('now'))`,
  ).run(id, projectId)
  return id
}

// ─── Public surface ────────────────────────────────────────────────────────

describe('heartbeatService — public surface', () => {
  it('getState() returns a fresh shallow copy each call', () => {
    const a = heartbeat.getState()
    a.status = 'tampered'
    const b = heartbeat.getState()
    expect(b.status).not.toBe('tampered')
  })

  it('start() is idempotent — second call is a no-op', () => {
    heartbeat.start()
    heartbeat.start()
    heartbeat.stop()
    // No assertion needed beyond "no throw + final stop succeeds".
    expect(heartbeat.getState().status).toBe('stopped')
  })

  it('stop() flips state.status to "stopped"', () => {
    heartbeat.start()
    expect(['watching', 'starting', 'sleeping']).toContain(heartbeat.getState().status)
    heartbeat.stop()
    expect(heartbeat.getState().status).toBe('stopped')
  })

  it('sleep() sets dex_sleep_until and isSleeping() reflects the state', () => {
    const r = heartbeat.sleep(5)
    expect(r.sleeping).toBe(true)
    expect(typeof r.until).toBe('string')
    expect(heartbeat.isSleeping()).toBe(true)
    heartbeat.wake()
    expect(heartbeat.isSleeping()).toBeFalsy()
  })

  it('wake() clears the sleep setting and flips status to "watching"', () => {
    heartbeat.sleep(5)
    heartbeat.wake()
    expect(heartbeat.getState().status).toBe('watching')
    expect(heartbeat.isSleeping()).toBeFalsy()
  })

  it('clearScaffoldBackoff(projectId) does not throw on unknown id (no-op)', () => {
    expect(() => heartbeat.clearScaffoldBackoff('nonexistent')).not.toThrow()
  })
})

// ─── Concern #005 stop-gap: emitHeartbeatNote dedup window ─────────────────

describe('emitHeartbeatNote — 10s dedup window (concern #005 stop-gap)', () => {
  it('writes once on first call and SKIPS the second call within 10s for the same dedup key', async () => {
    insertProject('p-dedup')
    insertProjectSession('p-dedup')

    const key = 'p-dedup:TASK_FAILED:task-1'
    heartbeat.__test__.emitHeartbeatNote('p-dedup', 'Task failed: test', key)
    heartbeat.__test__.emitHeartbeatNote('p-dedup', 'Task failed: test (again)', key)
    await flushDynamicWrites()

    const rows = sqlite.getDb().prepare(
      "SELECT body FROM dex_messages WHERE session_id = 'sess-p-dedup'",
    ).all()
    expect(rows.length).toBe(1)
    expect(rows[0].body).toBe('Task failed: test')
  })

  it('different dedup keys (different entity_id) BOTH write', async () => {
    insertProject('p-multi')
    insertProjectSession('p-multi')

    heartbeat.__test__.emitHeartbeatNote('p-multi', 'Task failed: A', 'p-multi:TASK_FAILED:task-A')
    heartbeat.__test__.emitHeartbeatNote('p-multi', 'Task failed: B', 'p-multi:TASK_FAILED:task-B')
    await flushDynamicWrites()

    const rows = sqlite.getDb().prepare(
      "SELECT body FROM dex_messages WHERE session_id = 'sess-p-multi' ORDER BY created_at ASC",
    ).all()
    expect(rows.length).toBe(2)
  })

  it('a null/undefined dedup key always writes (preserves legacy behaviour)', async () => {
    insertProject('p-nodedup')
    insertProjectSession('p-nodedup')

    heartbeat.__test__.emitHeartbeatNote('p-nodedup', 'Note 1', null)
    heartbeat.__test__.emitHeartbeatNote('p-nodedup', 'Note 2', null)
    await flushDynamicWrites()

    const rows = sqlite.getDb().prepare(
      "SELECT body FROM dex_messages WHERE session_id = 'sess-p-nodedup'",
    ).all()
    expect(rows.length).toBe(2)
  })
})
