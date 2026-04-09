/**
 * Read API tests for the OS evidence endpoints — Phase 4.2 backend.
 * Covers /api/os/attempts, /api/os/attempts/:id, /api/os/definitions/:id/attempts,
 * /api/os/definitions/:id/validation-summary, /api/os/artifacts/:id,
 * /api/os/validation-results/:id, with happy path + 404 + filter cases.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'
import fs from 'node:fs'
import os from 'node:os'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let registerOsEvidence: any
let createRouter: any
let evidence: typeof import('../server/services/osEvidenceService.js')
let resultService: typeof import('../server/services/osValidationResultService.js')
let defService: typeof import('../server/services/osDefinitionService.js')
let db: any
let artifactRoot: string

beforeAll(async () => {
  artifactRoot = fs.mkdtempSync(join(os.tmpdir(), 'os-ev-api-'))
  process.env.OS_ARTIFACTS_DIR = artifactRoot

  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-ev-api-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  evidence = await import('../server/services/osEvidenceService.js')
  resultService = await import('../server/services/osValidationResultService.js')
  defService = await import('../server/services/osDefinitionService.js')
  ;({ default: registerOsEvidence } = await import('../server/routes/osEvidence.js'))
  ;({ createRouter } = await import('../server/router.js'))
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
  fs.rmSync(artifactRoot, { recursive: true, force: true })
  delete process.env.OS_ARTIFACTS_DIR
})

beforeEach(() => {
  db.exec('DELETE FROM os_validation_results')
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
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
  registerOsEvidence(router)
  const req = mockReq('GET', url)
  const res = mockRes()
  await router.handle(req, res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

let counter = 0
function makeAttempt(overrides: Record<string, any> = {}) {
  counter += 1
  return evidence.startAttempt({
    source_type: 'task',
    source_id: `task-${counter}`,
    project_id: 'proj-1',
    department_id: 'engineering',
    stage: 'build',
    engine_type: 'openclaw',
    ...overrides,
  })
}

function makeValidationDef() {
  counter += 1
  return defService.createDefinition({
    definition_type: 'validation',
    key: `validation/test-${counter}`,
    title: 'Test validation',
  })
}

// ─── GET /api/os/attempts ──────────────────────────────────────────────────

describe('GET /api/os/attempts', () => {
  it('returns all attempts when no filters', async () => {
    makeAttempt()
    makeAttempt()
    const { status, body } = await call('/api/os/attempts')
    expect(status).toBe(200)
    expect(body.attempts.length).toBe(2)
    expect(body.attempts[0]).toHaveProperty('source_type')
    expect(body.attempts[0]).toHaveProperty('engine_type')
  })

  it('filters by status', async () => {
    const a = makeAttempt()
    evidence.completeAttempt(a.id)
    makeAttempt() // running
    const { body } = await call('/api/os/attempts?status=completed')
    expect(body.attempts.length).toBe(1)
    expect(body.attempts[0].status).toBe('completed')
  })

  it('filters by engine_type', async () => {
    makeAttempt({ engine_type: 'openclaw' })
    makeAttempt({ engine_type: 'cursor' })
    const { body } = await call('/api/os/attempts?engine_type=cursor')
    expect(body.attempts.length).toBe(1)
    expect(body.attempts[0].engine_type).toBe('cursor')
  })

  it('filters by source_type and project_id', async () => {
    makeAttempt({ source_type: 'task', project_id: 'p1' })
    makeAttempt({ source_type: 'scan', project_id: 'p1' })
    makeAttempt({ source_type: 'task', project_id: 'p2' })
    const { body } = await call('/api/os/attempts?source_type=task&project_id=p1')
    expect(body.attempts.length).toBe(1)
  })

  it('filters by date range (since/until)', async () => {
    const a = makeAttempt()
    evidence.updateAttempt(a.id, { stage: 'build' })
    db.prepare("UPDATE os_attempts SET started_at = '2026-04-01T10:00:00Z' WHERE id = ?").run(a.id)
    const b = makeAttempt()
    db.prepare("UPDATE os_attempts SET started_at = '2026-04-05T10:00:00Z' WHERE id = ?").run(b.id)

    const r1 = await call('/api/os/attempts?since=2026-04-03T00:00:00Z')
    expect(r1.body.attempts.length).toBe(1)
    expect(r1.body.attempts[0].id).toBe(b.id)

    const r2 = await call('/api/os/attempts?until=2026-04-03T00:00:00Z')
    expect(r2.body.attempts.length).toBe(1)
    expect(r2.body.attempts[0].id).toBe(a.id)
  })
})

// ─── GET /api/os/attempts/:id ──────────────────────────────────────────────

describe('GET /api/os/attempts/:id', () => {
  it('returns attempt + artifacts + validation_results', async () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'hello',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'cost_record', storage_type: 'db', content: '{"cost_usd":0.1}',
    })
    const def = makeValidationDef()
    resultService.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed', summary: 'all good',
    })

    const { status, body } = await call(`/api/os/attempts/${a.id}`)
    expect(status).toBe(200)
    expect(body.attempt.id).toBe(a.id)
    expect(body.artifacts.length).toBe(2)
    expect(body.artifacts.every((art: any) => 'metadata' in art)).toBe(true)
    expect(body.validation_results.length).toBe(1)
    expect(body.validation_results[0].status).toBe('passed')
  })

  it('returns 404 with structured error for unknown id', async () => {
    const { status, body } = await call('/api/os/attempts/nope')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

// ─── GET /api/os/definitions/:id/attempts ──────────────────────────────────

describe('GET /api/os/definitions/:id/attempts', () => {
  it('returns only attempts that have a validation_result for this definition', async () => {
    const def = makeValidationDef()
    const otherDef = makeValidationDef()
    const a1 = makeAttempt()
    const a2 = makeAttempt()
    const a3 = makeAttempt()
    resultService.recordResult({ attempt_id: a1.id, validation_definition_id: def.id, status: 'passed' })
    resultService.recordResult({ attempt_id: a2.id, validation_definition_id: def.id, status: 'failed' })
    resultService.recordResult({ attempt_id: a3.id, validation_definition_id: otherDef.id, status: 'passed' })

    const { status, body } = await call(`/api/os/definitions/${def.id}/attempts`)
    expect(status).toBe(200)
    expect(body.attempts.length).toBe(2)
    const ids = new Set(body.attempts.map((a: any) => a.id))
    expect(ids.has(a1.id)).toBe(true)
    expect(ids.has(a2.id)).toBe(true)
    expect(ids.has(a3.id)).toBe(false)
  })

  it('attaches a result_summary to each attempt with latest_status and count', async () => {
    const def = makeValidationDef()
    const a = makeAttempt()
    resultService.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'failed', classification: 'playbook_gap' })
    resultService.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'passed' })
    const { body } = await call(`/api/os/definitions/${def.id}/attempts`)
    expect(body.attempts[0].result_summary.count).toBe(2)
    expect(body.attempts[0].result_summary.latest_status).toBeTruthy()
  })

  it('filters by engine_type and status', async () => {
    const def = makeValidationDef()
    const a1 = makeAttempt({ engine_type: 'openclaw' })
    const a2 = makeAttempt({ engine_type: 'cursor' })
    evidence.completeAttempt(a1.id)
    resultService.recordResult({ attempt_id: a1.id, validation_definition_id: def.id, status: 'passed' })
    resultService.recordResult({ attempt_id: a2.id, validation_definition_id: def.id, status: 'passed' })

    const r1 = await call(`/api/os/definitions/${def.id}/attempts?engine_type=cursor`)
    expect(r1.body.attempts.length).toBe(1)
    expect(r1.body.attempts[0].engine_type).toBe('cursor')

    const r2 = await call(`/api/os/definitions/${def.id}/attempts?status=completed`)
    expect(r2.body.attempts.length).toBe(1)
    expect(r2.body.attempts[0].id).toBe(a1.id)
  })

  it('returns 404 for unknown definition', async () => {
    const { status, body } = await call('/api/os/definitions/nope/attempts')
    expect(status).toBe(404)
    expect(body.error.code).toBe('NOT_FOUND')
  })
})

// ─── GET /api/os/definitions/:id/validation-summary ───────────────────────

describe('GET /api/os/definitions/:id/validation-summary', () => {
  it('returns status + classification breakdown + recent failures', async () => {
    const def = makeValidationDef()
    const cases: Array<['passed' | 'failed' | 'partial', string | null]> = [
      ['passed', null],
      ['passed', null],
      ['passed', null],
      ['failed', 'execution_issue'],
      ['failed', 'playbook_gap'],
      ['partial', null],
    ]
    for (const [status, classification] of cases) {
      const a = makeAttempt()
      resultService.recordResult({
        attempt_id: a.id, validation_definition_id: def.id,
        status, classification: classification as any ?? undefined,
        summary: classification ? `failed: ${classification}` : status,
      })
    }
    const { status, body } = await call(`/api/os/definitions/${def.id}/validation-summary`)
    expect(status).toBe(200)
    expect(body.status.counts).toEqual({ passed: 3, failed: 2, partial: 1, not_evaluable: 0 })
    expect(body.status.pass_rate).toBeCloseTo(0.5)
    expect(body.classification.counts.execution_issue).toBe(1)
    expect(body.classification.counts.playbook_gap).toBe(1)
    expect(body.recent_failures.length).toBe(2)
    expect(body.recent_failures[0].attempt).not.toBeNull()
    expect(body.recent_failures[0].classification).toBeTruthy()
  })

  it('returns 404 for unknown definition', async () => {
    const { status } = await call('/api/os/definitions/nope/validation-summary')
    expect(status).toBe(404)
  })

  it('returns null pass_rate when no results yet', async () => {
    const def = makeValidationDef()
    const { body } = await call(`/api/os/definitions/${def.id}/validation-summary`)
    expect(body.status.total).toBe(0)
    expect(body.status.pass_rate).toBeNull()
    expect(body.recent_failures).toEqual([])
  })
})

// ─── GET /api/os/artifacts/:id ─────────────────────────────────────────────

describe('GET /api/os/artifacts/:id', () => {
  it('returns artifact metadata', async () => {
    const a = makeAttempt()
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log', storage_type: 'db', content: 'log line',
      metadata: { engine: 'openclaw' },
    })
    const { status, body } = await call(`/api/os/artifacts/${art.id}`)
    expect(status).toBe(200)
    expect(body.artifact.id).toBe(art.id)
    expect(body.artifact.artifact_type).toBe('stdout_log')
    expect(body.artifact.metadata).toEqual({ engine: 'openclaw' })
  })

  it('returns 404 for unknown id', async () => {
    const { status } = await call('/api/os/artifacts/nope')
    expect(status).toBe(404)
  })
})

// ─── GET /api/os/validation-results/:id ────────────────────────────────────

describe('GET /api/os/validation-results/:id', () => {
  it('returns the parsed validation result with deviations and recommended_action', async () => {
    const def = makeValidationDef()
    const a = makeAttempt()
    const result = resultService.recordResult({
      attempt_id: a.id,
      validation_definition_id: def.id,
      status: 'failed',
      classification: 'playbook_gap',
      alignment_score: 0.5,
      summary: 'tests pass but readme missing',
      deviations: [{ check_id: 'readme', detail: 'no README' }],
      recommended_action: { kind: 'edit_playbook', target: 'engineering/readme' },
    })
    const { status, body } = await call(`/api/os/validation-results/${result.id}`)
    expect(status).toBe(200)
    expect(body.validation_result.classification).toBe('playbook_gap')
    expect(body.validation_result.alignment_score).toBeCloseTo(0.5)
    expect(body.validation_result.deviations[0].check_id).toBe('readme')
    expect(body.validation_result.recommended_action.kind).toBe('edit_playbook')
  })

  it('returns 404 for unknown id', async () => {
    const { status } = await call('/api/os/validation-results/nope')
    expect(status).toBe(404)
  })
})
