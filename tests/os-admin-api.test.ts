/**
 * Admin route test — POST /api/os/admin/seed-inventory.
 * Verifies the route invokes the importer end-to-end and is idempotent
 * on re-run (returns the same shape with no fresh `created` counts).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let registerOsAdmin: any
let createRouter: any
let defs: typeof import('../server/repos/osDefinitionRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-admin-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  defs = await import('../server/repos/osDefinitionRepo.js')
  ;({ default: registerOsAdmin } = await import('../server/routes/osAdmin.js'))
  ;({ createRouter } = await import('../server/router.js'))
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_parser_contracts')
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

function mockReq(method: string, url: string, body?: object): any {
  const req = new EventEmitter() as any
  req.method = method
  req.url = url
  req.headers = {}
  if (body) {
    setTimeout(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    }, 0)
  } else {
    setTimeout(() => req.emit('end'), 0)
  }
  return req
}

function mockRes(): any {
  const res: any = {
    statusCode: null as number | null,
    headers: {} as Record<string, string>,
    body: '',
    headersSent: false,
    writeHead(status: number, headers?: Record<string, string>) {
      res.statusCode = status
      res.headers = { ...res.headers, ...headers }
      res.headersSent = true
    },
    end(data?: string) { if (data) res.body += data; res.ended = true },
    write(data: string) { res.body += data },
    ended: false,
  }
  return res
}

async function call(method: string, url: string, body?: object) {
  const router = createRouter()
  registerOsAdmin(router)
  const req = mockReq(method, url, body)
  const res = mockRes()
  await router.handle(req, res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

describe('POST /api/os/admin/seed-inventory', () => {
  it('seeds the OS inventory and returns a per-category summary', async () => {
    expect(defs.listAll().length).toBe(0)
    const { status, body } = await call('POST', '/api/os/admin/seed-inventory', {})
    expect(status).toBe(200)
    expect(body.summary).toHaveProperty('playbooks')
    expect(body.summary).toHaveProperty('prompts')
    expect(body.summary).toHaveProperty('validations')
    expect(body.summary).toHaveProperty('parser_contracts')
    expect(body.summary).toHaveProperty('scheduler_systems')
    expect(body.summary.playbooks.created).toBeGreaterThan(0)
    expect(defs.listAll().length).toBeGreaterThan(50)
  })

  it('is idempotent — re-running creates 0 new rows', async () => {
    await call('POST', '/api/os/admin/seed-inventory', {})
    const initialCount = defs.listAll().length

    const { status, body } = await call('POST', '/api/os/admin/seed-inventory', {})
    expect(status).toBe(200)
    expect(defs.listAll().length).toBe(initialCount)
    for (const counts of Object.values(body.summary)) {
      expect((counts as { created: number }).created).toBe(0)
    }
  })

  it('returns a details payload with per-category items lists', async () => {
    const { body } = await call('POST', '/api/os/admin/seed-inventory', {})
    expect(body.details).toHaveProperty('playbooks')
    expect(body.details).toHaveProperty('prompts')
    expect(body.details).toHaveProperty('parser_contracts')
    expect(Array.isArray(body.details.playbooks)).toBe(true)
    expect(body.details.playbooks.length).toBeGreaterThan(0)
  })
})
