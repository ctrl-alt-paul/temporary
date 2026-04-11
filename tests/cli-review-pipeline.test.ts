/**
 * End-to-end tests for the CLI review pipeline.
 * Mocks spawnCliEngine to avoid actual CLI invocations.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { EventEmitter } from 'events'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

// Mock spawnCliEngine before any imports that use it
vi.mock('../server/services/cliEngineService.js', () => ({
  spawnCliEngine: vi.fn(),
}))

let db: any
let cliReview: typeof import('../server/services/osCliReviewService.js')
let reviewService: typeof import('../server/services/osWorkflowReviewService.js')
let reviewRepo: typeof import('../server/repos/osWorkflowReviewRepo.js')
let defRepo: typeof import('../server/repos/osDefinitionRepo.js')
let registry: typeof import('../server/services/osWorkflowRegistry.js')
let registerOsWorkflows: any
let createRouter: any
let importer: typeof import('../server/services/osInventoryImporter.js')
let spawnMock: any

const baseMockResult = {
  result: '',
  usage: { tokens_input: 100, tokens_output: 200 },
  cost: 0.01,
  sessionId: 'mock-session-123',
  error: null,
  timedOut: false,
  isRateLimit: false,
}

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `cli-review-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  importer = await import('../server/services/osInventoryImporter.js')
  cliReview = await import('../server/services/osCliReviewService.js')
  reviewService = await import('../server/services/osWorkflowReviewService.js')
  reviewRepo = await import('../server/repos/osWorkflowReviewRepo.js')
  defRepo = await import('../server/repos/osDefinitionRepo.js')
  registry = await import('../server/services/osWorkflowRegistry.js')
  ;({ default: registerOsWorkflows } = await import('../server/routes/osWorkflows.js'))
  ;({ createRouter } = await import('../server/router.js'))
  const cliEngine = await import('../server/services/cliEngineService.js')
  spawnMock = cliEngine.spawnCliEngine as any
  importer.runInventoryImport()
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_workflow_reviews')
  spawnMock.mockReset()
  spawnMock.mockResolvedValue({ ...baseMockResult })
})

/** Wait for fire-and-forget jobs to complete */
const tick = () => new Promise((r) => setTimeout(r, 150))

// ─── HTTP harness ──────────────────────────────────────────────────────────

function mockReq(method: string, url: string, body?: any): any {
  const req = new EventEmitter() as any
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  setTimeout(() => {
    if (body) req.emit('data', Buffer.from(JSON.stringify(body)))
    req.emit('end')
  }, 0)
  return req
}

function mockRes(): any {
  const res: any = {
    statusCode: null as number | null,
    body: '',
    headers: {} as Record<string, string>,
    headersSent: false,
    writeHead(s: number, h?: Record<string, string>) { res.statusCode = s; Object.assign(res.headers, h) },
    end(d?: string) { if (d) res.body += d; res.ended = true },
    write(d: string) { res.body += d },
    ended: false,
  }
  return res
}

// ─── review dispatch + parsing ─────────────────────────────���────────────

describe('CLI review dispatch', () => {
  it('parses recommendations from CLI agent output', async () => {
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<recommendations>{"recommendations":[{"id":"r1","kind":"edit_content","title":"Fix gap","description":"Playbook says X but validation skips","target_file":"server/a.js"}]}</recommendations>',
    })

    const reviewId = reviewService.createReviewRecord('engineering-feature', { engine: 'claude-code' })
    await cliReview.dispatchReview(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.status).toBe('completed')
    expect(review.recommendations.length).toBe(1)
    expect(review.recommendations[0].title).toBe('Fix gap')
    expect(review.session_key).toBe('mock-session-123')
  })

  it('handles empty recommendations', async () => {
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<recommendations>{"recommendations":[]}</recommendations>',
    })

    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    await cliReview.dispatchReview(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.status).toBe('completed')
    expect(review.recommendations.length).toBe(0)
  })

  it('handles CLI agent errors', async () => {
    spawnMock.mockResolvedValueOnce({ ...baseMockResult, result: '', error: 'Rate limit exceeded' })

    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    await cliReview.dispatchReview(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.status).toBe('failed')
    expect(review.error_message).toContain('Rate limit')
  })

  it('handles output without recommendation tags', async () => {
    spawnMock.mockResolvedValueOnce({ ...baseMockResult, result: 'Could not complete review.' })

    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    await cliReview.dispatchReview(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.status).toBe('completed')
    expect(review.recommendations.length).toBe(0)
  })
})

// ─── apply dispatch ─────────────────────────────────────────────────────

describe('CLI apply dispatch', () => {
  it('continues session and parses changes', async () => {
    // Review first
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<recommendations>{"recommendations":[{"id":"r1","kind":"edit_content","title":"Fix","description":"Do","target_file":"a.js"}]}</recommendations>',
    })
    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    await cliReview.dispatchReview(reviewId, { engine: 'claude-code' })
    await tick()

    // Apply
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<changes>{"files_changed":["a.js"],"tests_passed":true,"test_output_summary":"52 passing"}</changes>',
    })
    await cliReview.dispatchApply(reviewId, ['r1'], { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.changes.files_changed).toContain('a.js')
    expect(review.changes.tests_passed).toBe(true)
    // Session was resumed
    expect(spawnMock.mock.calls[1][1].resumeSessionId).toBe('mock-session-123')
  })

  it('rejects with no accepted recommendations', async () => {
    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    reviewRepo.updateFields(reviewId, { status: 'completed', recommendations: '[]' })
    await expect(cliReview.dispatchApply(reviewId, [], {})).rejects.toThrow(/No accepted/)
  })
})

// ─── verify dispatch ────────────────────────────────────────────────────

describe('CLI verify dispatch', () => {
  it('parses verification and detects failures', async () => {
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<verification>{"files":[{"file":"a.js","verdict":"pass","issues":[]},{"file":"b.js","verdict":"has_issues","issues":["Missing import"]}],"cross_file":{"verdict":"has_issues","issues":["Broken ref"]},"tests":{"passed":false}}</verification>',
    })

    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    reviewRepo.updateFields(reviewId, { status: 'completed', changes_json: '{"files_changed":["a.js","b.js"]}' })

    await cliReview.dispatchVerify(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.verify_changes.all_pass).toBe(false)
    expect(review.verify_changes.files[1].verdict).toBe('has_issues')
    expect(review.verify_changes.cross_file.verdict).toBe('has_issues')
  })

  it('detects all-pass verification', async () => {
    spawnMock.mockResolvedValueOnce({
      ...baseMockResult,
      result: '<verification>{"files":[{"file":"a.js","verdict":"pass","issues":[]}],"cross_file":{"verdict":"pass","issues":[]},"tests":{"passed":true}}</verification>',
    })

    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    reviewRepo.updateFields(reviewId, { status: 'completed', changes_json: '{"files_changed":["a.js"]}' })

    await cliReview.dispatchVerify(reviewId, { engine: 'claude-code' })
    await tick()

    const { review } = reviewService.getReview(reviewId)
    expect(review.verify_changes.all_pass).toBe(true)
  })
})

// ─── routes ─────────────────────────────────────────────────────��───────

describe('CLI review routes', () => {
  it('POST cli-review returns 202 with review_id', async () => {
    const router = createRouter()
    registerOsWorkflows(router)
    const req = mockReq('POST', '/api/os/workflows/engineering-feature/cli-review', { engine: 'claude-code' })
    const res = mockRes()
    await router.handle(req, res)
    expect(res.statusCode).toBe(202)
    expect(JSON.parse(res.body).review_id).toBeTruthy()
  })

  it('POST cli-review returns 404 for unknown workflow', async () => {
    const router = createRouter()
    registerOsWorkflows(router)
    const req = mockReq('POST', '/api/os/workflows/not-real/cli-review', { engine: 'claude-code' })
    const res = mockRes()
    await router.handle(req, res)
    expect(res.statusCode).toBe(404)
  })

  it('POST update-registry returns 202', async () => {
    const router = createRouter()
    registerOsWorkflows(router)
    const req = mockReq('POST', '/api/os/admin/update-registry', { engine: 'claude-code' })
    const res = mockRes()
    await router.handle(req, res)
    expect(res.statusCode).toBe(202)
  })

  it('GET workflow-reviews/:id returns review detail', async () => {
    const reviewId = reviewService.createReviewRecord('engineering-feature', {})
    const router = createRouter()
    registerOsWorkflows(router)
    const req = mockReq('GET', `/api/os/workflow-reviews/${reviewId}`)
    const res = mockRes()
    await router.handle(req, res)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).review.workflow_id).toBe('engineering-feature')
  })
})

// ─── managed prompts ───────────────────────────────────────────────────��

describe('CLI review prompts are managed definitions', () => {
  it('all 4 CLI review prompts exist in the database', () => {
    const keys = ['prompt/cli-review', 'prompt/cli-apply', 'prompt/cli-verify', 'prompt/cli-registry-update']
    for (const key of keys) {
      const def = defRepo.findByKey(key)
      expect(def, `${key} should exist`).toBeTruthy()
      expect(def.definition_type).toBe('prompt')
    }
  })

  it('CLI review prompts are in the ai-review workflow', () => {
    const aiReview = registry.ALL_WORKFLOWS.find((w: any) => w.id === 'ai-review')
    expect(aiReview).toBeTruthy()
    expect(aiReview.members).toContain('prompt/cli-review')
    expect(aiReview.members).toContain('prompt/cli-apply')
    expect(aiReview.members).toContain('prompt/cli-verify')
    expect(aiReview.members).toContain('prompt/cli-registry-update')
  })
})
