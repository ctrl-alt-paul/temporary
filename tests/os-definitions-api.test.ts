/**
 * Mutation API tests — Phase 2 Task 04.
 * Covers the full /api/os/* mutation surface plus the diff service and
 * stale-publish protection from osPublishService.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let registerOsDefinitions: any
let createRouter: any
let defService: typeof import('../server/services/osDefinitionService.js')
let versionService: typeof import('../server/services/osVersionService.js')
let bindingService: typeof import('../server/services/osBindingService.js')
let diffService: typeof import('../server/services/osDiffService.js')
let publishService: typeof import('../server/services/osPublishService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-defapi-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  defService = await import('../server/services/osDefinitionService.js')
  versionService = await import('../server/services/osVersionService.js')
  bindingService = await import('../server/services/osBindingService.js')
  diffService = await import('../server/services/osDiffService.js')
  publishService = await import('../server/services/osPublishService.js')
  ;({ default: registerOsDefinitions } = await import('../server/routes/osDefinitions.js'))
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

// ─── HTTP harness ───────────────────────────────────────────────────────────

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
  registerOsDefinitions(router)
  const req = mockReq(method, url, body)
  const res = mockRes()
  await router.handle(req, res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

let counter = 0
function makeKey(prefix = 't') {
  counter += 1
  return `${prefix}/${Date.now()}-${counter}`
}

// ─── POST /api/os/definitions ───────────────────────────────────────────────

describe('POST /api/os/definitions', () => {
  it('creates a definition and returns 201', async () => {
    const { status, body } = await call('POST', '/api/os/definitions', {
      definition_type: 'playbook',
      key: makeKey(),
      title: 'Test',
      owner_domain: 'engineering',
    })
    expect(status).toBe(201)
    expect(body.definition.status).toBe('draft')
    expect(body.definition.id).toBeTruthy()
  })

  it('returns 400 with structured error for invalid type', async () => {
    const { status, body } = await call('POST', '/api/os/definitions', {
      definition_type: 'bogus',
      key: makeKey(),
      title: 'X',
    })
    expect(status).toBe(400)
    expect(body.error.code).toBe('VALIDATION_ERROR')
  })

  it('returns 409 on duplicate key', async () => {
    const key = makeKey()
    await call('POST', '/api/os/definitions', { definition_type: 'playbook', key, title: 'A' })
    const { status, body } = await call('POST', '/api/os/definitions', {
      definition_type: 'playbook', key, title: 'B',
    })
    expect(status).toBe(409)
    expect(body.error.code).toBe('CONFLICT')
  })
})

// ─── POST /api/os/definitions/:id/versions ──────────────────────────────────

describe('POST /api/os/definitions/:id/versions', () => {
  it('creates a draft version and returns 201', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/versions`, {
      content_body: '# hello', content_format: 'markdown',
    })
    expect(status).toBe(201)
    expect(body.version.version_number).toBe(1)
    expect(body.version.published_at).toBeNull()
  })

  it('returns 409 when a draft already exists', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    versionService.createDraft(def.id, { content_body: 'a' })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/versions`, {
      content_body: 'b',
    })
    expect(status).toBe(409)
    expect(body.error.code).toBe('CONFLICT')
  })

  it('returns 404 for unknown definition', async () => {
    const { status, body } = await call('POST', '/api/os/definitions/nope/versions', {
      content_body: 'x',
    })
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

// ─── PATCH /api/os/definition-versions/:versionId ───────────────────────────

describe('PATCH /api/os/definition-versions/:versionId', () => {
  it('edits a draft version', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'a' })
    const { status, body } = await call('PATCH', `/api/os/definition-versions/${v.id}`, {
      content_body: 'b', change_summary: 'edited',
    })
    expect(status).toBe(200)
    expect(body.version.content_body).toBe('b')
    expect(body.version.change_summary).toBe('edited')
  })

  it('returns 409 when editing a published version', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'a' })
    versionService.publishDraft(v.id)
    const { status, body } = await call('PATCH', `/api/os/definition-versions/${v.id}`, {
      content_body: 'b',
    })
    expect(status).toBe(409)
    expect(body.error.code).toBe('CONFLICT')
  })
})

// ─── POST /api/os/definition-versions/:versionId/publish ────────────────────

describe('POST /api/os/definition-versions/:versionId/publish', () => {
  it('publishes a draft and returns the version with published_at set', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'a' })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(200)
    expect(body.version.published_at).toBeTruthy()
  })

  it('rejects stale publish (expected_current_version_id mismatch)', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, { content_body: 'a' })
    versionService.publishDraft(v1.id) // current_version_id = v1
    const v2 = versionService.createDraft(def.id, { content_body: 'b' })
    // Caller thinks current is null (saw the def before any publish)
    const { status, body } = await call(
      'POST',
      `/api/os/definition-versions/${v2.id}/publish`,
      { expected_current_version_id: null }
    )
    expect(status).toBe(409)
    expect(body.error.code).toBe('CONFLICT')
    expect(body.error.message).toContain('stale publish')
  })

  it('rejects publishing a validation definition with a malformed check spec', async () => {
    const def = defService.createDefinition({
      definition_type: 'validation', key: makeKey('validation'), title: 'V',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({
        version: 1,
        checks: [{ id: 'bad', kind: 'no_such_kind' }],
      }),
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(400)
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.message).toMatch(/check\[0\]\.kind must be one of/)
  })

  it('rejects publishing a validation definition with unparseable JSON content', async () => {
    const def = defService.createDefinition({
      definition_type: 'validation', key: makeKey('validation'), title: 'V',
    })
    const v = versionService.createDraft(def.id, {
      content_body: 'not valid json {',
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(400)
    expect(body.error.message).toMatch(/check spec is not valid JSON/)
  })

  it('allows publishing a validation definition whose content is metadata-only (no checks key)', async () => {
    const def = defService.createDefinition({
      definition_type: 'validation', key: makeKey('validation'), title: 'V',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({ source_file: 'server/services/validationService.js' }),
      content_format: 'json',
    })
    const { status } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(200)
  })

  it('rejects publishing a parser_contract definition with neither marker_format nor pattern', async () => {
    const def = defService.createDefinition({
      definition_type: 'parser_contract', key: makeKey('parser-contract'), title: 'C',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({ contract_key: 'TEST', title: 'T' }),
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(400)
    expect(body.error.message).toMatch(/must include marker_format and\/or pattern/)
  })

  it('rejects publishing a parser_contract with an invalid regex pattern', async () => {
    const def = defService.createDefinition({
      definition_type: 'parser_contract', key: makeKey('parser-contract'), title: 'C',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({
        contract_key: 'TEST', title: 'T', pattern: '[unclosed',
      }),
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(400)
    expect(body.error.message).toMatch(/not a valid regex/)
  })

  it('allows publishing a parser_contract definition with a valid spec', async () => {
    const def = defService.createDefinition({
      definition_type: 'parser_contract', key: makeKey('parser-contract'), title: 'C',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({
        contract_key: 'TEST', title: 'T',
        marker_format: '<!--TEST-->',
        pattern: '<!--TEST-->',
      }),
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(200)
    expect(body.version.published_at).toBeTruthy()
  })

  it('allows publishing a validation definition with a valid check spec', async () => {
    const def = defService.createDefinition({
      definition_type: 'validation', key: makeKey('validation'), title: 'V',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({
        version: 1,
        checks: [{ id: 'has_files', kind: 'artifact_present', params: { artifact_type: 'file_manifest' } }],
      }),
      content_format: 'json',
    })
    const { status, body } = await call('POST', `/api/os/definition-versions/${v.id}/publish`)
    expect(status).toBe(200)
    expect(body.version.published_at).toBeTruthy()
  })

  it('accepts publish when expected_current_version_id matches', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, { content_body: 'a' })
    versionService.publishDraft(v1.id)
    const v2 = versionService.createDraft(def.id, { content_body: 'b' })
    const { status, body } = await call(
      'POST',
      `/api/os/definition-versions/${v2.id}/publish`,
      { expected_current_version_id: v1.id }
    )
    expect(status).toBe(200)
    expect(body.version.published_at).toBeTruthy()
  })
})

// ─── POST /api/os/definitions/:id/archive ───────────────────────────────────

describe('POST /api/os/definitions/:id/archive', () => {
  it('archives a definition', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/archive`)
    expect(status).toBe(200)
    expect(body.definition.status).toBe('archived')
  })
})

// ─── Bindings ───────────────────────────────────────────────────────────────

describe('Binding routes', () => {
  it('creates, edits, and deletes a binding', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const create = await call('POST', `/api/os/definitions/${def.id}/bindings`, {
      binding_type: 'task_execution',
      department_id: 'engineering',
      stage: 'build',
      priority: 5,
    })
    expect(create.status).toBe(201)
    const id = create.body.binding.id

    const patch = await call('PATCH', `/api/os/bindings/${id}`, {
      priority: 99, active: false,
    })
    expect(patch.status).toBe(200)
    expect(patch.body.binding.priority).toBe(99)
    expect(patch.body.binding.active).toBe(0)

    const del = await call('DELETE', `/api/os/bindings/${id}`)
    expect(del.status).toBe(200)
    expect(del.body.ok).toBe(true)
  })

  it('returns 404 for unknown binding on PATCH/DELETE', async () => {
    const patch = await call('PATCH', '/api/os/bindings/nope', { priority: 1 })
    expect(patch.status).toBe(404)
    const del = await call('DELETE', '/api/os/bindings/nope')
    expect(del.status).toBe(404)
  })

  it('returns 400 for invalid binding_type', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/bindings`, {
      binding_type: 'made_up',
    })
    expect(status).toBe(400)
    expect(body.error.code).toBe('VALIDATION_ERROR')
  })
})

// ─── Diff endpoint + service ────────────────────────────────────────────────

describe('GET /api/os/definition-versions/:versionId/diff', () => {
  it('returns same=true when draft equals published', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, { content_body: '# unchanged' })
    versionService.publishDraft(v1.id)
    const { status, body } = await call('GET', `/api/os/definition-versions/${v1.id}/diff?against=published`)
    expect(status).toBe(200)
    expect(body.same).toBe(true)
    expect(body.summary.added).toBe(0)
    expect(body.summary.removed).toBe(0)
  })

  it('returns line ops when draft differs from published', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, { content_body: 'one\ntwo\nthree' })
    versionService.publishDraft(v1.id)
    const v2 = versionService.createDraft(def.id, { content_body: 'one\nTWO\nthree' })
    const { status, body } = await call('GET', `/api/os/definition-versions/${v2.id}/diff`)
    expect(status).toBe(200)
    expect(body.same).toBe(false)
    expect(body.summary.added).toBe(1)
    expect(body.summary.removed).toBe(1)
    expect(body.lines).toContainEqual({ kind: 'unchanged', line: 'one' })
    expect(body.lines).toContainEqual({ kind: 'removed', line: 'two' })
    expect(body.lines).toContainEqual({ kind: 'added', line: 'TWO' })
  })

  it('returns base=null when no published version exists', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, { content_body: 'first draft' })
    const { status, body } = await call('GET', `/api/os/definition-versions/${v1.id}/diff`)
    expect(status).toBe(200)
    expect(body.base).toBeNull()
    expect(body.summary.added).toBe(1)
  })

  it('rejects unsupported against parameter', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'x' })
    const { status, body } = await call('GET', `/api/os/definition-versions/${v.id}/diff?against=v3`)
    expect(status).toBe(400)
    expect(body.error.code).toBe('VALIDATION_ERROR')
  })

  it('canonicalises JSON content (formatting drift is unchanged)', () => {
    const def = defService.createDefinition({
      definition_type: 'prompt', key: makeKey('prompt'), title: 'D',
    })
    const v1 = versionService.createDraft(def.id, {
      content_body: '{"a":1,"b":2}', content_format: 'json',
    })
    versionService.publishDraft(v1.id)
    const v2 = versionService.createDraft(def.id, {
      content_body: '{\n  "a": 1,\n  "b": 2\n}', content_format: 'json',
    })
    const result = diffService.diffVersion(v2.id)
    expect(result.same).toBe(true)
  })
})

// ─── AI review routes ──────────────────────────────────────────────────────

describe('AI review routes', () => {
  it('POST /ai-review on a definition with no published version returns the stub envelope', async () => {
    // The route harness has no gateway configured, so when there IS a
    // published version the LLM call falls through to the stub. We test
    // the specific "no published version" branch here so the assertion
    // is deterministic regardless of gateway state.
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/ai-review`, {
      model: 'claude-opus-4-6', mode: 'critique',
    })
    expect(status).toBe(200)
    expect(body.source).toBe('stub')
    expect(body.recommendations).toEqual([])
    expect(body.model).toBe('claude-opus-4-6')
    expect(body.notice).toContain('No published version')
  })

  it('POST /ai-draft creates a draft via the version service', async () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const { status, body } = await call('POST', `/api/os/definitions/${def.id}/ai-draft`, {
      content_body: '# AI suggested',
      change_summary: 'AI seed',
    })
    expect(status).toBe(201)
    expect(body.version.content_body).toBe('# AI suggested')
    expect(body.version.published_at).toBeNull()
  })

  it('POST /ai-review returns 404 for unknown definition', async () => {
    const { status, body } = await call('POST', '/api/os/definitions/nope/ai-review', {})
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

// ─── publishService unit guard ──────────────────────────────────────────────

describe('osPublishService.publishVersion', () => {
  it('does nothing extra when no expected_current_version_id is supplied', () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'a' })
    const result = publishService.publishVersion(v.id)
    expect(result.published_at).toBeTruthy()
  })

  it('throws ConflictError when expected_current_version_id mismatches', () => {
    const def = defService.createDefinition({
      definition_type: 'playbook', key: makeKey(), title: 'D',
    })
    const v = versionService.createDraft(def.id, { content_body: 'a' })
    expect(() => publishService.publishVersion(v.id, {
      expected_current_version_id: 'fake-id',
    })).toThrow(/stale publish/)
  })
})
