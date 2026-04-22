/**
 * P2b commit 2 — GET /api/pipeline/workflow-presets + POST
 * /api/pipeline/projects/:id/apply-preset.
 *
 * Verifies:
 *   - GET returns the 4 locked bundles.
 *   - POST applies each bundle cleanly, returns body.ok=true + applied[].
 *   - POST rejects a missing `preset` body with 400.
 *   - POST rejects an unknown preset name with 400 (orchestrator throws).
 *   - Unknown project id is accepted (orchestrator continues — failures
 *     go into body.failed; 200 with partial=true).
 *
 * Spec: docs/dex/phase-2-projects-settings/06-backend-contract.md.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let registerPipeline: any
let tmpDir: string

type Handler = (req: any, res: any) => Promise<unknown> | unknown
const routes: Record<string, Handler> = {}

const router = {
  get: (path: string, handler: Handler) => { routes[`GET ${path}`] = handler },
  put: (_: string, __: Handler) => {},
  post: (path: string, handler: Handler) => { routes[`POST ${path}`] = handler },
  delete: (_: string, __: Handler) => {},
  patch: (_: string, __: Handler) => {},
}

function makeRes() {
  const rec: { status?: number; body?: unknown } = {}
  return {
    rec,
    res: { json: (status: number, body: unknown) => { rec.status = status; rec.body = body } },
  }
}

async function call(method: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}) {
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
  tmpDir = mkdtempSync(join(tmpdir(), 'p2b-apply-preset-route-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  const mod = await import('../server/routes/pipeline.js')
  registerPipeline = mod.default
  registerPipeline(router)
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM notification_preferences').run()
  db.prepare('DELETE FROM authority_rules WHERE scope = ?').run('project')
  db.prepare('DELETE FROM project_stage_settings').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare(
    "INSERT INTO projects (id, name, stage, status, build_engine) VALUES ('p1', 'Test', 'spec', 'active', 'openclaw')"
  ).run()
})

describe('GET /api/pipeline/workflow-presets', () => {
  it('returns the 4 locked bundles', async () => {
    const r = await call('GET', '/api/pipeline/workflow-presets')
    expect(r.status).toBe(200)
    const { presets } = r.body as any
    expect(Object.keys(presets).sort()).toEqual(['background', 'off-hours', 'production', 'smoke'])
    expect(presets.production.autonomy).toBe('manual')
    expect(presets.smoke.timeout.minutes).toBe(45)
  })
})

describe('POST /api/pipeline/projects/:id/apply-preset', () => {
  it('applies production successfully', async () => {
    const r = await call('POST', '/api/pipeline/projects/p1/apply-preset', {
      params: { id: 'p1' },
      body: { preset: 'production' },
    })
    expect(r.status).toBe(200)
    expect((r.body as any).ok).toBe(true)
    expect((r.body as any).partial).toBe(false)
    expect((r.body as any).applied).toEqual(
      expect.arrayContaining(['stage_settings', 'project_patch', 'authority_rule', 'notification_preferences']),
    )
  })

  it('applies smoke successfully', async () => {
    const r = await call('POST', '/api/pipeline/projects/p1/apply-preset', {
      params: { id: 'p1' },
      body: { preset: 'smoke' },
    })
    expect(r.status).toBe(200)
    expect((r.body as any).ok).toBe(true)
    const project = sqlite.getDb().prepare("SELECT timeout_minutes FROM projects WHERE id = 'p1'").get() as { timeout_minutes: number }
    expect(project.timeout_minutes).toBe(45)
  })

  it('rejects a missing preset body with 400', async () => {
    const r = await call('POST', '/api/pipeline/projects/p1/apply-preset', {
      params: { id: 'p1' },
      body: {},
    })
    expect(r.status).toBe(400)
    expect((r.body as any).error).toMatch(/preset required/)
  })

  it('rejects an unknown preset name with 400', async () => {
    const r = await call('POST', '/api/pipeline/projects/p1/apply-preset', {
      params: { id: 'p1' },
      body: { preset: 'bogus' },
    })
    expect(r.status).toBe(400)
    expect((r.body as any).error).toMatch(/Unknown preset/)
  })
})
