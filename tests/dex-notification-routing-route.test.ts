/**
 * Regression: PUT /api/dex/notification-routing/:eventType threw
 * ReferenceError("require is not defined") when inserting a brand-new
 * event_type row. Root cause was a stray CommonJS `require('node:crypto')`
 * inside an ESM-loaded handler — worked only for rows that already
 * existed (update branch). Gloworm 2.1 CEO report: "apply ceo compact
 * button doesnt work" with 500s from every event PUT.
 *
 * This test captures the route handlers via the register function's
 * router mock and drives PUT → GET round-trip end-to-end. Ensures the
 * insert branch stays working and no ESM/CJS mismatch sneaks back.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let registerDexSettings: any
let tmpDir: string

type Handler = (req: any, res: any) => Promise<unknown> | unknown
const routes: Record<string, Handler> = {}

const router = {
  get: (path: string, handler: Handler) => { routes[`GET ${path}`] = handler },
  put: (path: string, handler: Handler) => { routes[`PUT ${path}`] = handler },
  post: (_: string, __: Handler) => {},
  delete: (_: string, __: Handler) => {},
}

function makeRes() {
  const rec: { status?: number; body?: unknown } = {}
  return {
    rec,
    res: {
      json: (status: number, body: unknown) => { rec.status = status; rec.body = body },
    },
  }
}

async function call(method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
  const handler = routes[`${method} ${path}`] || routes[`${method} ${resolveRoute(path, method)}`]
  if (!handler) throw new Error(`no handler for ${method} ${path}`)
  const { rec, res } = makeRes()
  await handler({ params: opts.params || {}, body: opts.body || {} }, res)
  return rec
}

// Lightweight route matcher so tests can use the full path instead of the
// ':eventType' template key.
function resolveRoute(path: string, method: string): string {
  for (const key of Object.keys(routes)) {
    const [m, templatePath] = key.split(' ')
    if (m !== method) continue
    const regex = new RegExp('^' + templatePath.replace(/:\w+/g, '[^/]+') + '$')
    if (regex.test(path)) return templatePath
  }
  return path
}

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-routing-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  const mod = await import('../server/routes/dexSettings.js')
  registerDexSettings = mod.default
  registerDexSettings(router)
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  sqlite.getDb().prepare('DELETE FROM notification_preferences').run()
})

describe('PUT /api/dex/notification-routing/:eventType', () => {
  it('inserts a brand-new event_type preference (the Gloworm 500 regression)', async () => {
    const r = await call('PUT', '/api/dex/notification-routing/task.started', {
      params: { eventType: 'task.started' },
      body: { channels_json: { app: false, telegram: false, chat: false }, muted: true },
    })
    expect(r.status).toBe(200)
    expect((r.body as any).ok).toBe(true)
    const row = sqlite.getDb().prepare(
      "SELECT muted, channels_json FROM notification_preferences WHERE event_type = 'task.started'"
    ).get() as any
    expect(row.muted).toBe(1)
    expect(JSON.parse(row.channels_json)).toEqual({ app: false, telegram: false, chat: false })
  })

  it('updates an existing preference idempotently', async () => {
    await call('PUT', '/api/dex/notification-routing/plan.materialised', {
      params: { eventType: 'plan.materialised' },
      body: { channels_json: {}, muted: true },
    })
    const r = await call('PUT', '/api/dex/notification-routing/plan.materialised', {
      params: { eventType: 'plan.materialised' },
      body: { channels_json: { app: true }, muted: false },
    })
    expect(r.status).toBe(200)
    const row = sqlite.getDb().prepare(
      "SELECT muted, channels_json FROM notification_preferences WHERE event_type = 'plan.materialised'"
    ).get() as any
    expect(row.muted).toBe(0)
    expect(JSON.parse(row.channels_json)).toEqual({ app: true })
    const count = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM notification_preferences WHERE event_type = 'plan.materialised'"
    ).get() as any
    expect(count.n).toBe(1)
  })

  it('rejects missing channels_json', async () => {
    const r = await call('PUT', '/api/dex/notification-routing/task.completed', {
      params: { eventType: 'task.completed' },
      body: { muted: true },
    })
    expect(r.status).toBe(400)
  })

  it('applies a full CEO-compact sweep (10 events) without error', async () => {
    const keys = [
      'task.started', 'task.completed', 'task.reset',
      'plan.materialised', 'plan.rescheduled', 'plan.delayed',
      'deliverable.approved', 'validation.passed',
      'pipeline.stage_advanced', 'proposal.validation_completed',
    ]
    for (const key of keys) {
      const r = await call('PUT', `/api/dex/notification-routing/${key}`, {
        params: { eventType: key },
        body: { channels_json: {}, muted: true },
      })
      expect(r.status).toBe(200)
    }
    const muted = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM notification_preferences WHERE scope = 'event_type' AND muted = 1"
    ).get() as any
    expect(muted.n).toBe(10)
  })
})

describe('GET /api/dex/notification-routing', () => {
  it('returns the full list of event_type preferences', async () => {
    await call('PUT', '/api/dex/notification-routing/task.failed', {
      params: { eventType: 'task.failed' },
      body: { channels_json: { app: true, telegram: true }, muted: false },
    })
    const r = await call('GET', '/api/dex/notification-routing')
    expect(r.status).toBe(200)
    const body = r.body as { preferences: any[] }
    expect(body.preferences.length).toBe(1)
    expect(body.preferences[0].event_type).toBe('task.failed')
  })
})
