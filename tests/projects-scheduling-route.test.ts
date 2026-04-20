/**
 * Phase E slice 02 — PUT /api/projects/:id/scheduling.
 * Covers range validation, partial updates, idempotency, 404 on unknown
 * project, and the PROJECT_SCHEDULING_UPDATED ledger entry.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let registerProjectScheduling: any
let tmpDir: string

type Handler = (req: any, res: any) => Promise<unknown> | unknown
const routes: Record<string, Handler> = {}

const router = {
  get: (_: string, __: Handler) => {},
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

async function call(
  method: string,
  path: string,
  opts: { params?: Record<string, string>; body?: unknown } = {},
) {
  const handler = routes[`${method} ${path}`] || routes[`${method} ${resolveRoute(path, method)}`]
  if (!handler) throw new Error(`no handler for ${method} ${path}`)
  const { rec, res } = makeRes()
  await handler({ params: opts.params || {}, body: opts.body || {} }, res)
  return rec
}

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
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-scheduling-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  const mod = await import('../server/routes/projectScheduling.js')
  registerProjectScheduling = mod.default
  registerProjectScheduling(router)

  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-X', 'Project X', 'build')").run()
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  // Reset to defaults from migration 084 so per-test expectations are stable.
  sqlite.getDb().prepare(
    "UPDATE projects SET reschedule_buffer_min = 30, max_reschedule_attempts = 2, scheduling_slot_min = NULL WHERE id = 'proj-X'",
  ).run()
  sqlite.getDb().prepare(
    "DELETE FROM audit_log WHERE event_type = 'PROJECT_SCHEDULING_UPDATED'",
  ).run()
})

describe('PUT /api/projects/:id/scheduling — happy paths', () => {
  it('updates all three fields and writes a PROJECT_SCHEDULING_UPDATED audit entry', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { reschedule_buffer_min: 45, max_reschedule_attempts: 3, scheduling_slot_min: 15 },
    })
    expect(r.status).toBe(200)
    expect((r.body as any).scheduling).toEqual({
      reschedule_buffer_min: 45,
      max_reschedule_attempts: 3,
      scheduling_slot_min: 15,
    })

    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'PROJECT_SCHEDULING_UPDATED' AND entity_id = 'proj-X'",
    ).get() as any
    expect(audit).toBeTruthy()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.changed_fields.sort()).toEqual(['max_reschedule_attempts', 'reschedule_buffer_min', 'scheduling_slot_min'])
    expect(meta.before.reschedule_buffer_min).toBe(30)
    expect(meta.after.reschedule_buffer_min).toBe(45)
  })

  it('accepts a partial update — only reschedule_buffer_min', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { reschedule_buffer_min: 90 },
    })
    expect(r.status).toBe(200)
    const row = sqlite.getDb().prepare(
      'SELECT reschedule_buffer_min, max_reschedule_attempts, scheduling_slot_min FROM projects WHERE id = ?',
    ).get('proj-X') as any
    expect(row.reschedule_buffer_min).toBe(90)
    expect(row.max_reschedule_attempts).toBe(2) // untouched default
    expect(row.scheduling_slot_min).toBeNull()
  })

  it('clears scheduling_slot_min by passing null (inherit global)', async () => {
    await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { scheduling_slot_min: 30 },
    })
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { scheduling_slot_min: null },
    })
    expect(r.status).toBe(200)
    const row = sqlite.getDb().prepare(
      'SELECT scheduling_slot_min FROM projects WHERE id = ?',
    ).get('proj-X') as any
    expect(row.scheduling_slot_min).toBeNull()
  })

  it('is idempotent — same PUT twice yields the same row', async () => {
    const body = { reschedule_buffer_min: 15, max_reschedule_attempts: 5, scheduling_slot_min: 30 }
    await call('PUT', '/api/projects/proj-X/scheduling', { params: { id: 'proj-X' }, body })
    await call('PUT', '/api/projects/proj-X/scheduling', { params: { id: 'proj-X' }, body })
    const row = sqlite.getDb().prepare(
      'SELECT reschedule_buffer_min, max_reschedule_attempts, scheduling_slot_min FROM projects WHERE id = ?',
    ).get('proj-X') as any
    expect(row).toEqual(body)
  })
})

describe('PUT /api/projects/:id/scheduling — validation', () => {
  it('rejects reschedule_buffer_min below 1', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { reschedule_buffer_min: 0 },
    })
    expect(r.status).toBe(400)
  })

  it('rejects max_reschedule_attempts above 10', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { max_reschedule_attempts: 11 },
    })
    expect(r.status).toBe(400)
  })

  it('rejects max_reschedule_attempts negative', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { max_reschedule_attempts: -1 },
    })
    expect(r.status).toBe(400)
  })

  it('rejects scheduling_slot_min below 5', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { scheduling_slot_min: 4 },
    })
    expect(r.status).toBe(400)
  })

  it('rejects non-integer values', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: { reschedule_buffer_min: 30.5 },
    })
    expect(r.status).toBe(400)
  })

  it('rejects an empty body (no fields supplied)', async () => {
    const r = await call('PUT', '/api/projects/proj-X/scheduling', {
      params: { id: 'proj-X' },
      body: {},
    })
    expect(r.status).toBe(400)
  })
})

describe('PUT /api/projects/:id/scheduling — error paths', () => {
  it('returns 404 when the project does not exist', async () => {
    const r = await call('PUT', '/api/projects/nonexistent/scheduling', {
      params: { id: 'nonexistent' },
      body: { reschedule_buffer_min: 45 },
    })
    expect(r.status).toBe(404)
  })
})
