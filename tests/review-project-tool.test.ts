/**
 * Phase E slice 05 — review_project tool registration + validation.
 * Covers: the tool is present in the registry, validates project_id
 * correctly, and dispatches to reviewProjectService with invokeSubAgent
 * stubbed out.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

vi.mock('../server/services/dex/subAgentInvocation.js', () => ({
  invokeSubAgent: vi.fn(async () => ({
    ok: true, actionId: 'act-1',
    output: { summary: '```json\n[]\n```', toolCallsIssued: 0, failures: [], parsed: {} },
  })),
}))

let sqlite: any
let registry: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-reviewtool-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  registry = await import('../server/services/dex/toolRegistry/index.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
})

function insertProject(id: string) {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage, status) VALUES (?, ?, 'maintain', 'active')`,
  ).run(id, `Project ${id}`)
}

describe('review_project tool registration', () => {
  it('is present in the tools registry with expected shape', () => {
    const tool = registry.findTool('review_project')
    expect(tool).not.toBeNull()
    expect(tool.capability_group).toBe('project_review')
    expect(tool.danger_zone).toBe(false)
    expect(tool.requires_approval_in).toEqual([])
    expect(typeof tool.dispatch).toBe('function')
    expect(typeof tool.validateInput).toBe('function')
  })

  it('validateInput rejects missing project_id', () => {
    const tool = registry.findTool('review_project')
    const res = tool.validateInput({})
    expect(res.ok).toBe(false)
    expect(res.errors.some((e: string) => e.includes('project_id'))).toBe(true)
  })

  it('validateInput rejects unknown project_id', () => {
    const tool = registry.findTool('review_project')
    const res = tool.validateInput({ project_id: 'ghost' })
    expect(res.ok).toBe(false)
    expect(res.errors.some((e: string) => /not_found/.test(e))).toBe(true)
  })

  it('validateInput accepts an existing project', () => {
    insertProject('pTool1')
    const tool = registry.findTool('review_project')
    const res = tool.validateInput({ project_id: 'pTool1' })
    expect(res.ok).toBe(true)
  })

  it('dispatch returns a summary for a valid project', async () => {
    insertProject('pTool2')
    const tool = registry.findTool('review_project')
    const res = await tool.dispatch({ project_id: 'pTool2' }, {})
    expect(res.ok).toBe(true)
    expect(res.summary).toBeDefined()
    expect(res.summary.project_id).toBe('pTool2')
    expect(res.summary.findings_total).toBe(0)
  })

  it('captureAfter produces a compact ledger-friendly snapshot', async () => {
    insertProject('pTool3')
    const tool = registry.findTool('review_project')
    const out = await tool.dispatch({ project_id: 'pTool3' }, {})
    const snap = tool.captureAfter(out)
    expect(snap.findings_total).toBe(0)
    expect(snap.tasks_created).toBe(0)
    expect(snap.proposals_created).toBe(0)
  })
})
