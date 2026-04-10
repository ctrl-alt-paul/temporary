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

// ─── workflow AI review (Piece B2) ────────────────────────────────────────

describe('reviewWorkflow — service', () => {
  let aiReviewService: typeof import('../server/services/osWorkflowAiReview.js')
  beforeAll(async () => {
    aiReviewService = await import('../server/services/osWorkflowAiReview.js')
  })

  function gatewayReturning(text: string, error: string | null = null) {
    return {
      chatCompletion: async () => ({
        text, usage: { prompt_tokens: 200, completion_tokens: 100 }, error,
      }),
      sendAndStream: async (_k: string, _p: string, opts: any) => {
        if (text && opts?.onDelta) opts.onDelta(text)
        return { text, usage: { prompt_tokens: 200, completion_tokens: 100 }, error }
      },
    }
  }

  it('reviews a full workflow and returns recommendations with target_definition_id', async () => {
    importer.runInventoryImport()
    // Get the engineering-feature workflow's first non-missing member
    const { workflow } = workflowQuery.getWorkflowDetail('engineering-feature')
    const firstMember = workflow.members.find((m: any) => !m.missing)!
    const targetId = firstMember.definition_id

    const gateway = gatewayReturning(
      `<recommendations>${JSON.stringify({
        recommendations: [
          { id: 'r1', target_definition_id: targetId, kind: 'edit_content', title: 'Tighten X', description: 'Y', target: 'line 1' },
          { id: 'r2', target_definition_id: targetId, kind: 'note', title: 'Looks good', description: 'overall' },
        ],
      })}</recommendations>`
    )
    const result = await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(result.workflow_id).toBe('engineering-feature')
    expect(result.source).toBe('llm')
    expect(result.recommendations.length).toBe(2)
    expect(result.recommendations[0].target_definition_id).toBe(targetId)
    expect(result.recommendations[0].target_definition_key).toBe(firstMember.key)
    expect(result.member_count).toBeGreaterThan(5)
  })

  it('builds a prompt that includes every member with role + content', async () => {
    importer.runInventoryImport()
    let capturedPrompt = ''
    const gateway = {
      chatCompletion: async (_k: string, msgs: any[]) => {
        capturedPrompt = msgs.find((m) => m.role === 'user')?.content ?? ''
        return { text: '<recommendations>{"recommendations":[]}</recommendations>', usage: null, error: null }
      },
    }
    await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(capturedPrompt).toContain('Workflow Review Request')
    expect(capturedPrompt).toContain('Engineering · Feature tasks')
    // Member lookup table + full content sections
    expect(capturedPrompt).toContain('Member lookup table')
    expect(capturedPrompt).toContain('definition_id')
    // Roles surface in the per-member content sections
    expect(capturedPrompt).toContain('primary')
    expect(capturedPrompt).toContain('shared_common')
    expect(capturedPrompt).toContain('task_prompt')
    expect(capturedPrompt).toContain('parser_contract')
    // Mandatory attribution instructions
    expect(capturedPrompt).toContain('MUST have a valid target_definition_id')
  })

  it('drops recommendations whose target_definition_id is unknown (hallucination guard)', async () => {
    importer.runInventoryImport()
    const gateway = gatewayReturning(
      `<recommendations>${JSON.stringify({
        recommendations: [
          { id: 'r1', target_definition_id: 'def-not-real', kind: 'note', title: 'X', description: 'Y' },
        ],
      })}</recommendations>`
    )
    const result = await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(result.recommendations.length).toBe(0)
  })

  it('accepts recommendations that target by key instead of id', async () => {
    importer.runInventoryImport()
    const gateway = gatewayReturning(
      `<recommendations>${JSON.stringify({
        recommendations: [
          { id: 'r1', target_definition_key: 'engineering/feature', kind: 'note', title: 'X', description: 'Y' },
        ],
      })}</recommendations>`
    )
    const result = await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(result.recommendations.length).toBe(1)
    expect(result.recommendations[0].target_definition_key).toBe('engineering/feature')
    expect(result.recommendations[0].target_definition_id).toBeTruthy()
  })

  it('returns workflow stub envelope when no members are seeded', async () => {
    // Don't run the importer
    const gateway = gatewayReturning('x')
    const result = await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(result.source).toBe('stub')
    expect(result.notice).toContain('no seeded members')
  })

  it('returns workflow stub envelope when the gateway errors', async () => {
    importer.runInventoryImport()
    const gateway = gatewayReturning('', 'gateway 503')
    const result = await aiReviewService.reviewWorkflow('engineering-feature', { gateway })
    expect(result.source).toBe('stub')
    expect(result.notice).toContain('gateway 503')
  })

  it('throws NotFoundError for unknown workflow id', async () => {
    await expect(
      aiReviewService.reviewWorkflow('not-a-workflow', { gateway: gatewayReturning('x') })
    ).rejects.toThrow(/not found/)
  })
})

describe('reviewWorkflowStream — service', () => {
  let aiReviewService: typeof import('../server/services/osWorkflowAiReview.js')
  beforeAll(async () => {
    aiReviewService = await import('../server/services/osWorkflowAiReview.js')
  })

  it('emits chunk callbacks via onChunk and returns the parsed envelope', async () => {
    importer.runInventoryImport()
    const text = `<recommendations>{"recommendations":[]}</recommendations>`
    const chunks: string[] = []
    const gateway = {
      sendAndStream: async (_k: string, _p: string, opts: any) => {
        opts?.onDelta?.(text.slice(0, 20))
        opts?.onDelta?.(text.slice(20))
        return { text, usage: null, error: null }
      },
      chatCompletion: async () => ({ text, usage: null, error: null }),
    }
    const result = await aiReviewService.reviewWorkflowStream(
      'engineering-feature',
      { gateway },
      (c: string) => chunks.push(c),
    )
    expect(chunks.length).toBe(2)
    expect(result.source).toBe('llm')
  })
})

// ─── routes ────────────────────────────────────────────────────────────────

// ─── workflow evidence / validation / versions (Pass 2.1) ────────────────

describe('GET /api/os/workflows/:id/evidence', () => {
  it('returns 200 with the evidence envelope', async () => {
    importer.runInventoryImport()
    const { status, body } = await call('/api/os/workflows/engineering-feature/evidence')
    expect(status).toBe(200)
    expect(body.workflow_id).toBe('engineering-feature')
    expect(typeof body.total_attempts).toBe('number')
    expect(Array.isArray(body.attempts)).toBe(true)
  })

  it('returns 404 for unknown workflow', async () => {
    const { status, body } = await call('/api/os/workflows/nope/evidence')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

describe('GET /api/os/workflows/:id/validation-summary', () => {
  it('returns 200 with status + classification + per_member', async () => {
    importer.runInventoryImport()
    const { status, body } = await call('/api/os/workflows/engineering-feature/validation-summary')
    expect(status).toBe(200)
    expect(body.workflow_id).toBe('engineering-feature')
    expect(body.status.counts).toBeDefined()
    expect(body.classification.counts).toBeDefined()
    expect(Array.isArray(body.per_member)).toBe(true)
    expect(body.validation_member_count).toBeGreaterThan(0)
  })

  it('returns 404 for unknown workflow', async () => {
    const { status, body } = await call('/api/os/workflows/nope/validation-summary')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

describe('GET /api/os/workflows/:id/versions', () => {
  it('returns 200 with version entries per member', async () => {
    importer.runInventoryImport()
    const { status, body } = await call('/api/os/workflows/engineering-feature/versions')
    expect(status).toBe(200)
    expect(body.workflow_id).toBe('engineering-feature')
    expect(body.total_versions).toBeGreaterThan(0)
    expect(Array.isArray(body.versions)).toBe(true)
    // every entry has a member_key + version_number
    for (const v of body.versions) {
      expect(v.member_key).toBeTruthy()
      expect(typeof v.version_number).toBe('number')
    }
  })

  it('returns 404 for unknown workflow', async () => {
    const { status, body } = await call('/api/os/workflows/nope/versions')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

describe('POST /api/os/workflows/:id/ai-review', () => {
  it('returns 404 for unknown workflow id', async () => {
    const router = createRouter()
    registerOsWorkflows(router)
    const req = mockReq('POST', '/api/os/workflows/nope/ai-review') as any
    // POST handlers need a body — emit a JSON one
    req.removeAllListeners('end')
    setTimeout(() => {
      req.emit('data', Buffer.from('{}'))
      req.emit('end')
    }, 0)
    const res = mockRes()
    await router.handle(req, res)
    expect(res.statusCode).toBe(404)
  })
})
