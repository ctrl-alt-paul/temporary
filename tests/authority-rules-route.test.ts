/**
 * Phase E slice 02 — /api/dex/authority-rules CRUD routes.
 * Drives the Dex HQ Projects tab toggles. Covers:
 *   - GET with and without projectId filter
 *   - PUT idempotent upsert by composite key
 *   - DELETE + 404 on unknown id
 *   - Ledger entry written on mutations
 *   - Validation surface (missing / invalid fields)
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let registerDexAuthority: any
let tmpDir: string

type Handler = (req: any, res: any) => Promise<unknown> | unknown
const routes: Record<string, Handler> = {}

const router = {
  get: (path: string, handler: Handler) => { routes[`GET ${path}`] = handler },
  put: (path: string, handler: Handler) => { routes[`PUT ${path}`] = handler },
  post: (_: string, __: Handler) => {},
  delete: (path: string, handler: Handler) => { routes[`DELETE ${path}`] = handler },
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
  opts: { params?: Record<string, string>; query?: Record<string, string>; body?: unknown } = {},
) {
  const handler = routes[`${method} ${path}`] || routes[`${method} ${resolveRoute(path, method)}`]
  if (!handler) throw new Error(`no handler for ${method} ${path}`)
  const { rec, res } = makeRes()
  await handler(
    { params: opts.params || {}, query: opts.query || {}, body: opts.body || {} },
    res,
  )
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
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-authority-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  const mod = await import('../server/routes/dexAuthority.js')
  registerDexAuthority = mod.default
  registerDexAuthority(router)

  // Two test projects to scope rules to.
  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-A', 'Project A', 'build')").run()
  sqlite.getDb().prepare("INSERT INTO projects (id, name, stage) VALUES ('proj-B', 'Project B', 'build')").run()
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  // Clear only CEO-created rules between tests; seeds from migration 073 stay.
  sqlite.getDb().prepare("DELETE FROM authority_rules WHERE created_by <> 'seed'").run()
  sqlite.getDb().prepare(
    "DELETE FROM audit_log WHERE event_type IN ('AUTHORITY_RULE_UPSERTED', 'AUTHORITY_RULE_DELETED')",
  ).run()
})

describe('GET /api/dex/authority-rules', () => {
  it('returns every rule when no projectId filter is supplied', async () => {
    const r = await call('GET', '/api/dex/authority-rules')
    expect(r.status).toBe(200)
    const { rules } = r.body as { rules: any[] }
    // Migration 073 seeds 16+ rules.
    expect(rules.length).toBeGreaterThanOrEqual(16)
  })

  it('filters out project-scoped rules that belong to other projects', async () => {
    await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', project_id: 'proj-A', role: 'dex', action: 'tier_downgrade', resolution: 'escalate' },
    })
    await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', project_id: 'proj-B', role: 'dex', action: 'tier_downgrade', resolution: 'escalate' },
    })

    const r = await call('GET', '/api/dex/authority-rules', { query: { projectId: 'proj-A' } })
    const { rules } = r.body as { rules: any[] }
    const projectRules = rules.filter(x => x.scope === 'project')
    expect(projectRules.length).toBe(1)
    expect(projectRules[0].project_id).toBe('proj-A')
    // Globals still included in the view.
    expect(rules.some(x => x.scope === 'global')).toBe(true)
  })
})

describe('PUT /api/dex/authority-rules', () => {
  it('creates a new rule and writes an AUTHORITY_RULE_UPSERTED audit entry', async () => {
    const r = await call('PUT', '/api/dex/authority-rules', {
      body: {
        scope: 'project',
        project_id: 'proj-A',
        role: 'dex',
        action: 'approve_deliverable_when_stage_manual',
        resolution: 'auto',
        rationale: 'trust dex on proj-A',
      },
    })
    expect(r.status).toBe(200)
    const rule = (r.body as any).rule
    expect(rule.project_id).toBe('proj-A')
    expect(rule.resolution).toBe('auto')

    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'AUTHORITY_RULE_UPSERTED' AND entity_id = ?",
    ).get(rule.id)
    expect(audit).toBeTruthy()
    expect(audit.project_id).toBe('proj-A')
  })

  it('is idempotent by composite key — second PUT updates the same row', async () => {
    const first = await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', project_id: 'proj-A', role: 'dex', action: 'tier_downgrade', resolution: 'escalate' },
    })
    const firstId = (first.body as any).rule.id

    const second = await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', project_id: 'proj-A', role: 'dex', action: 'tier_downgrade', resolution: 'auto', rationale: 'flipped back' },
    })
    const secondId = (second.body as any).rule.id

    expect(secondId).toBe(firstId)
    expect((second.body as any).rule.resolution).toBe('auto')
    expect((second.body as any).rule.rationale).toBe('flipped back')

    const count = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM authority_rules WHERE scope = 'project' AND project_id = 'proj-A' AND role = 'dex' AND action = 'tier_downgrade'",
    ).get() as any
    expect(count.n).toBe(1)
  })

  it('rejects missing scope', async () => {
    const r = await call('PUT', '/api/dex/authority-rules', {
      body: { action: 'foo', resolution: 'auto' },
    })
    expect(r.status).toBe(400)
  })

  it('rejects invalid resolution value', async () => {
    const r = await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'global', role: 'dex', action: 'foo', resolution: 'maybe' },
    })
    expect(r.status).toBe(400)
  })

  it('rejects scope=project without project_id', async () => {
    const r = await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', role: 'dex', action: 'foo', resolution: 'auto' },
    })
    expect(r.status).toBe(400)
  })
})

describe('DELETE /api/dex/authority-rules/:id', () => {
  it('removes an existing rule and writes an AUTHORITY_RULE_DELETED audit entry', async () => {
    const created = await call('PUT', '/api/dex/authority-rules', {
      body: { scope: 'project', project_id: 'proj-A', role: 'dex', action: 'approve_gate', resolution: 'auto' },
    })
    const id = (created.body as any).rule.id

    const r = await call('DELETE', `/api/dex/authority-rules/${id}`, { params: { id } })
    expect(r.status).toBe(200)
    expect((r.body as any).ok).toBe(true)

    const row = sqlite.getDb().prepare('SELECT * FROM authority_rules WHERE id = ?').get(id)
    expect(row).toBeUndefined()

    const audit = sqlite.getDb().prepare(
      "SELECT * FROM audit_log WHERE event_type = 'AUTHORITY_RULE_DELETED' AND entity_id = ?",
    ).get(id)
    expect(audit).toBeTruthy()
    expect(audit.project_id).toBe('proj-A')
  })

  it('returns 404 when the rule id is unknown', async () => {
    const r = await call('DELETE', '/api/dex/authority-rules/does-not-exist', {
      params: { id: 'does-not-exist' },
    })
    expect(r.status).toBe(404)
  })
})
