/**
 * Read-only inventory API tests — Phase 1 Task 03.
 * Covers osInventoryQueryService filtering and the /api/os/* route surface.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let importer: typeof import('../server/services/osInventoryImporter.js')
let query: typeof import('../server/services/osInventoryQueryService.js')
let registerOsInventory: any
let createRouter: any
let defs: typeof import('../server/repos/osDefinitionRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-api-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  importer = await import('../server/services/osInventoryImporter.js')
  query = await import('../server/services/osInventoryQueryService.js')
  defs = await import('../server/repos/osDefinitionRepo.js')
  ;({ default: registerOsInventory } = await import('../server/routes/osInventory.js'))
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
  importer.runInventoryImport()
})

// ─── HTTP harness ───────────────────────────────────────────────────────────

function mockReq(method: string, url: string): any {
  const req = new EventEmitter() as any
  req.method = method
  req.url = url
  req.headers = {}
  setTimeout(() => req.emit('end'), 0)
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

async function makeRouter() {
  const router = createRouter()
  registerOsInventory(router)
  return router
}

async function callRoute(method: string, url: string) {
  const router = await makeRouter()
  const req = mockReq(method, url)
  const res = mockRes()
  await router.handle(req, res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

// ─── Service: filtering ─────────────────────────────────────────────────────

describe('osInventoryQueryService.listDefinitions', () => {
  it('returns all seeded definitions with no filters', () => {
    const { definitions } = query.listDefinitions()
    // 21 playbooks + 14 prompts (10 system + 2 AI + 2 verification) + 9 validations + 5 governance + 11 parser_contracts = 60
    expect(definitions.length).toBeGreaterThanOrEqual(61)
  })

  it('filters by type=validation (excludes governance/scheduler systems)', () => {
    const { definitions } = query.listDefinitions({ type: 'validation' })
    expect(definitions.length).toBe(9)
    expect(definitions.every((d: any) => d.type === 'validation')).toBe(true)
    expect(definitions.find((d: any) => d.key.startsWith('scheduler/'))).toBeUndefined()
  })

  it('filters by type=governance (returns scheduler/work-queue subsystems)', () => {
    const { definitions } = query.listDefinitions({ type: 'governance' })
    expect(definitions.length).toBe(5)
    expect(definitions.every((d: any) => d.type === 'governance')).toBe(true)
    expect(definitions.every((d: any) => d.key.startsWith('scheduler/'))).toBe(true)
  })

  it('filters by type=playbook', () => {
    const { definitions } = query.listDefinitions({ type: 'playbook' })
    expect(definitions.every((d: any) => d.type === 'playbook')).toBe(true)
    expect(definitions.length).toBeGreaterThanOrEqual(20)
  })

  it('filters by type=parser_contract', () => {
    const { definitions } = query.listDefinitions({ type: 'parser_contract' })
    expect(definitions.length).toBe(11)
    expect(definitions.every((d: any) => d.type === 'parser_contract')).toBe(true)
  })

  it('filters by domain=engineering', () => {
    const { definitions } = query.listDefinitions({ domain: 'engineering' })
    expect(definitions.every((d: any) => d.domain === 'engineering')).toBe(true)
  })

  it('filters by status=published (importer publishes everything)', () => {
    const { definitions } = query.listDefinitions({ status: 'published' })
    expect(definitions.length).toBeGreaterThan(0)
    expect(definitions.every((d: any) => d.status === 'published')).toBe(true)
  })

  it('filters by search across key and title', () => {
    const byKey = query.listDefinitions({ search: 'task-prompt' })
    expect(byKey.definitions.length).toBeGreaterThan(0)

    const byTitle = query.listDefinitions({ search: 'Nudge' })
    expect(byTitle.definitions.length).toBeGreaterThan(0)
  })
})

describe('osInventoryQueryService.getInventorySummary', () => {
  it('returns counts grouped by type', () => {
    const { counts } = query.getInventorySummary()
    expect(counts.parser_contracts).toBe(11)
    expect(counts.prompts).toBe(18) // 10 system + 2 AI review + 2 verification + 4 CLI review
    expect(counts.validations).toBe(9)
    expect(counts.governance).toBe(5)
    expect(counts.playbooks).toBeGreaterThanOrEqual(20)
    expect(counts.active_contracts).toBe(11)
    expect(counts.bindings).toBeGreaterThan(0)
    expect(counts.definitions_total).toBe(
      counts.playbooks + counts.prompts + counts.validations +
      counts.parser_contracts + counts.governance
    )
  })
})

// ─── Routes: happy path ─────────────────────────────────────────────────────

describe('GET /api/os/inventory/summary', () => {
  it('returns 200 with counts', async () => {
    const { status, body } = await callRoute('GET', '/api/os/inventory/summary')
    expect(status).toBe(200)
    expect(body.counts.parser_contracts).toBe(11)
  })
})

describe('GET /api/os/definitions', () => {
  it('returns 200 with all definitions when no filters', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions')
    expect(status).toBe(200)
    expect(Array.isArray(body.definitions)).toBe(true)
    expect(body.definitions.length).toBeGreaterThan(0)
  })

  it('honours type filter via query string', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions?type=prompt')
    expect(status).toBe(200)
    expect(body.definitions.length).toBe(18) // 10 system + 2 AI review + 2 verification + 4 CLI review
    expect(body.definitions.every((d: any) => d.type === 'prompt')).toBe(true)
  })

  it('honours search filter', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions?search=engineering')
    expect(status).toBe(200)
    expect(body.definitions.length).toBeGreaterThan(0)
  })
})

describe('GET /api/os/definitions/:id', () => {
  it('returns definition detail with current_version and binding count', async () => {
    const def = defs.findByKey('engineering/common')
    const { status, body } = await callRoute('GET', `/api/os/definitions/${def.id}`)
    expect(status).toBe(200)
    expect(body.definition.key).toBe('engineering/common')
    expect(body.current_version.content_body).toContain('#') // markdown
    expect(body.usage.binding_count).toBeGreaterThanOrEqual(1)
  })

  it('returns 404 with structured error for unknown id', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions/nope-not-real')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
    expect(body.error.message).toContain('not found')
    expect(body.error.retryable).toBe(false)
  })
})

describe('GET /api/os/definitions/:id/bindings', () => {
  it('returns bindings for a playbook with department-level binding', async () => {
    const def = defs.findByKey('product/common')
    const { status, body } = await callRoute('GET', `/api/os/definitions/${def.id}/bindings`)
    expect(status).toBe(200)
    expect(body.bindings.length).toBe(1)
    expect(body.bindings[0].department_id).toBe('product')
  })

  // Piece A3: response also carries human-readable where_used sentences
  // generated by osWhereUsedFormatter.
  it('also returns where_used sentences alongside the raw bindings', async () => {
    const def = defs.findByKey('product/common')
    const { status, body } = await callRoute('GET', `/api/os/definitions/${def.id}/bindings`)
    expect(status).toBe(200)
    expect(Array.isArray(body.where_used)).toBe(true)
    expect(body.where_used.length).toBe(1)
    expect(body.where_used[0].sentence).toBe('Used by all product tasks')
    expect(body.where_used[0].is_global).toBe(false)
    expect(body.where_used[0].active).toBe(true)
  })

  it('where_used renders the global default for a wildcard binding', async () => {
    const def = defs.findByKey('engineering/feature')
    // engineering/feature has a binding with task_type='feature'
    const { body } = await callRoute('GET', `/api/os/definitions/${def.id}/bindings`)
    expect(body.where_used[0].sentence).toContain('feature')
  })

  it('returns 404 for unknown definition', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions/nope/bindings')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

describe('GET /api/os/definitions/:id/versions', () => {
  it('returns version 1 after initial import', async () => {
    const def = defs.findByKey('engineering/common')
    const { status, body } = await callRoute('GET', `/api/os/definitions/${def.id}/versions`)
    expect(status).toBe(200)
    expect(body.versions.length).toBe(1)
    expect(body.versions[0].version_number).toBe(1)
  })

  it('returns 404 for unknown definition', async () => {
    const { status, body } = await callRoute('GET', '/api/os/definitions/nope/versions')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

describe('GET /api/os/contracts', () => {
  it('returns all 11 active parser contracts', async () => {
    const { status, body } = await callRoute('GET', '/api/os/contracts')
    expect(status).toBe(200)
    expect(body.contracts.length).toBe(11)
    const taskPlan = body.contracts.find((c: any) => c.contract_key === 'TASK_PLAN')
    expect(taskPlan.marker_format).toContain('TASK_PLAN')
    expect(taskPlan.schema).toHaveProperty('tasks')
    const taskComplete = body.contracts.find((c: any) => c.contract_key === 'TASK_COMPLETE')
    expect(taskComplete.failure_protocol.max_nudges).toBe(2)
  })
})
