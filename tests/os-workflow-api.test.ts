/**
 * Tests for the workflow registry + query service + read routes.
 * Phase 4 hardening Piece B1.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let importer: typeof import('../server/services/osInventoryImporter.js')
let workflowQuery: typeof import('../server/services/osWorkflowQueryService.js')
let registry: typeof import('../server/services/osWorkflowRegistry.js')
let registerOsWorkflows: any
let createRouter: any
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-workflow-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  importer = await import('../server/services/osInventoryImporter.js')
  workflowQuery = await import('../server/services/osWorkflowQueryService.js')
  registry = await import('../server/services/osWorkflowRegistry.js')
  ;({ default: registerOsWorkflows } = await import('../server/routes/osWorkflows.js'))
  ;({ createRouter } = await import('../server/router.js'))
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_validation_results')
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
  db.exec('DELETE FROM os_parser_contracts')
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

// ─── HTTP harness ──────────────────────────────────────────────────────────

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

async function call(url: string) {
  const router = createRouter()
  registerOsWorkflows(router)
  const req = mockReq('GET', url)
  const res = mockRes()
  await router.handle(req, res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

// ─── registry shape ────────────────────────────────────────────────────────

describe('osWorkflowRegistry — coverage', () => {
  it('exports a non-empty list of workflows', () => {
    expect(registry.ALL_WORKFLOWS.length).toBeGreaterThan(15)
  })

  it('every workflow has id, category, title, emoji, description', () => {
    for (const w of registry.ALL_WORKFLOWS) {
      expect(w.id, `${JSON.stringify(w)} missing id`).toBeTruthy()
      expect(w.category).toMatch(/^(task|operational|meta)$/)
      expect(w.title).toBeTruthy()
      expect(w.emoji).toBeTruthy()
      expect(w.description).toBeTruthy()
    }
  })

  it('all workflow ids are unique', () => {
    const ids = registry.ALL_WORKFLOWS.map((w) => w.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('every task workflow has a department + task_type + primary_playbook', () => {
    for (const w of registry.TASK_WORKFLOWS) {
      expect(w.department).toBeTruthy()
      expect(w.task_type).toBeTruthy()
      expect(w.primary_playbook).toBeTruthy()
    }
  })

  it('every department referenced has a defaults entry', () => {
    for (const w of registry.TASK_WORKFLOWS) {
      expect(registry.DEPARTMENT_DEFAULTS[w.department], `defaults for ${w.department}`).toBeDefined()
    }
  })

  it('cross-cutting validations + contracts are non-empty', () => {
    expect(registry.TASK_CROSS_CUTTING_VALIDATIONS.length).toBeGreaterThan(0)
    expect(registry.TASK_CROSS_CUTTING_CONTRACTS.length).toBeGreaterThan(0)
  })

  it('findWorkflowById returns the right entry', () => {
    expect(registry.findWorkflowById('engineering-feature')?.title).toContain('Engineering')
    expect(registry.findWorkflowById('not-real')).toBeNull()
  })
})

// ─── listWorkflows query ──────────────────────────────────────────────────

describe('osWorkflowQueryService.listWorkflows', () => {
  it('returns every registered workflow with category counts', () => {
    importer.runInventoryImport()
    const { workflows, counts } = workflowQuery.listWorkflows()
    expect(workflows.length).toBe(registry.ALL_WORKFLOWS.length)
    expect(counts.task).toBeGreaterThan(0)
    expect(counts.operational).toBeGreaterThan(0)
    expect(counts.meta).toBeGreaterThan(0)
    expect(counts.task + counts.operational + counts.meta).toBe(workflows.length)
  })

  it('each workflow summary has member_count > 0 once seeded', () => {
    importer.runInventoryImport()
    const { workflows } = workflowQuery.listWorkflows()
    for (const w of workflows) {
      expect(w.member_count, `${w.id}`).toBeGreaterThan(0)
    }
  })

  it('member_types breakdown reflects the constituent definition types', () => {
    importer.runInventoryImport()
    const { workflows } = workflowQuery.listWorkflows()
    const eng = workflows.find((w) => w.id === 'engineering-feature')!
    expect(eng.member_types.playbook).toBeGreaterThanOrEqual(2) // primary + common (+ runtime modules)
    expect(eng.member_types.prompt).toBeGreaterThanOrEqual(1)
    expect(eng.member_types.validation).toBeGreaterThanOrEqual(1)
    expect(eng.member_types.parser_contract).toBeGreaterThanOrEqual(1)
  })

  it('returns missing_count > 0 when definitions are not seeded', () => {
    // Don't run the importer — every workflow's members are missing
    const { workflows } = workflowQuery.listWorkflows()
    for (const w of workflows.filter((x) => x.category !== 'meta')) {
      expect(w.member_count, `${w.id} should have 0 real members`).toBe(0)
      expect(w.missing_count, `${w.id} should have missing members`).toBeGreaterThan(0)
    }
  })
})

// ─── getWorkflowDetail ─────────────────────────────────────────────────────

describe('osWorkflowQueryService.getWorkflowDetail', () => {
  it('returns full member list for engineering-feature with the right roles', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('engineering-feature')
    expect(workflow.id).toBe('engineering-feature')
    expect(workflow.department).toBe('engineering')
    expect(workflow.task_type).toBe('feature')

    const roles = workflow.members.map((m: any) => m.role)
    expect(roles).toContain('primary')
    expect(roles).toContain('shared_common')
    expect(roles).toContain('task_prompt')
    expect(roles).toContain('cli_prompt')
    expect(roles).toContain('runtime_module') // engineering has static + service
    expect(roles).toContain('cross_cutting_validation')
    expect(roles).toContain('parser_contract')
  })

  it('runtime_module members carry their runtime label', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('engineering-feature')
    const runtimes = workflow.members
      .filter((m: any) => m.role === 'runtime_module')
      .map((m: any) => m.runtime)
    expect(runtimes).toEqual(expect.arrayContaining(['static', 'service']))
  })

  it('non-engineering departments do not include runtime_module members', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('product-spec')
    const runtimeMembers = workflow.members.filter((m: any) => m.role === 'runtime_module')
    expect(runtimeMembers.length).toBe(0)
  })

  it('operational workflows return their explicit members + contracts', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('project-chat')
    const keys = workflow.members.map((m: any) => m.key)
    expect(keys).toContain('project-chat/system-prompt')
    // PS_EXTRACT contract is referenced and resolves to a parser_contract definition
    const contractMember = workflow.members.find((m: any) => m.contract_key === 'PS_EXTRACT')
    expect(contractMember).toBeTruthy()
  })

  it('AI review workflow surfaces the OS-managed AI prompts', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('ai-review')
    const keys = workflow.members.map((m: any) => m.key)
    expect(keys).toContain('prompt/ai-review-system')
    expect(keys).toContain('prompt/ai-review-apply')
  })

  it('meta workflow with member_query resolves dynamically', () => {
    importer.runInventoryImport()
    const { workflow } = workflowQuery.getWorkflowDetail('governance-scheduling')
    expect(workflow.member_count).toBe(5)
    for (const m of workflow.members) {
      expect(m.type).toBe('governance')
    }
  })

  it('throws NotFoundError for unknown workflow id', () => {
    expect(() => workflowQuery.getWorkflowDetail('not-real-workflow'))
      .toThrow(/not found/)
  })

  it('marks missing definitions with the missing flag', () => {
    // Importer not run — every member is missing
    const { workflow } = workflowQuery.getWorkflowDetail('engineering-feature')
    expect(workflow.member_count).toBe(0)
    expect(workflow.missing_count).toBeGreaterThan(0)
    for (const m of workflow.members) {
      expect(m.missing).toBe(true)
    }
  })
})

// ─── routes ────────────────────────────────────────────────────────────────

describe('GET /api/os/workflows', () => {
  it('returns 200 with the full workflow list', async () => {
    importer.runInventoryImport()
    const { status, body } = await call('/api/os/workflows')
    expect(status).toBe(200)
    expect(Array.isArray(body.workflows)).toBe(true)
    expect(body.workflows.length).toBeGreaterThan(15)
    expect(body.counts.task).toBeGreaterThan(0)
  })

  it('returns the registry shape (id, category, title, emoji, description, member_count)', async () => {
    importer.runInventoryImport()
    const { body } = await call('/api/os/workflows')
    const eng = body.workflows.find((w: any) => w.id === 'engineering-feature')
    expect(eng.title).toContain('Engineering')
    expect(eng.emoji).toBeTruthy()
    expect(eng.member_count).toBeGreaterThan(0)
  })
})

describe('GET /api/os/workflows/:id', () => {
  it('returns 200 with full member list', async () => {
    importer.runInventoryImport()
    const { status, body } = await call('/api/os/workflows/engineering-feature')
    expect(status).toBe(200)
    expect(body.workflow.id).toBe('engineering-feature')
    expect(Array.isArray(body.workflow.members)).toBe(true)
    expect(body.workflow.members.length).toBeGreaterThan(5)
  })

  it('returns 404 with structured error for unknown id', async () => {
    const { status, body } = await call('/api/os/workflows/nope')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})
