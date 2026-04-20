/**
 * Phase E slice 05 — reviewProjectService behaviour tests.
 * Covers:
 *   - parseFindings extracts JSON from transcript (fenced + bare).
 *   - routeFindings splits by severity into tasks vs proposals vs skipped.
 *   - assemblePrompt layers persona + review + context + substitutes {project_path}.
 *   - reviewProject emits tasks / proposals honouring severity filter when
 *     invokeSubAgent is mocked to return canned specialist transcripts.
 *   - Dedupe attaches evidence to an existing similar proposal instead of
 *     creating a duplicate.
 *
 * subAgentInvocation is stubbed via vi.mock so no live spawns occur.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

vi.mock('../server/services/dex/subAgentInvocation.js', () => {
  return {
    invokeSubAgent: vi.fn(),
  }
})

let sqlite: any
let svc: any
let subAgent: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-reviewproj-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  svc = await import('../server/services/dex/reviewProjectService.js')
  subAgent = await import('../server/services/dex/subAgentInvocation.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM proposals').run()
  db.prepare('DELETE FROM projects').run()
  vi.clearAllMocks()
})

function insertProject(id: string) {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage, status, path) VALUES (?, ?, 'maintain', 'active', ?)`,
  ).run(id, `Project ${id}`, `/tmp/${id}`)
}

function stubSpecialistFindings(findingsByRole: Record<string, any[]>) {
  subAgent.invokeSubAgent.mockImplementation(async ({ agentKey }: any) => {
    const findings = findingsByRole[agentKey] ?? []
    const json = JSON.stringify(findings, null, 2)
    return {
      ok: true,
      actionId: `act-${agentKey}`,
      output: { summary: `Done.\n\`\`\`json\n${json}\n\`\`\`\n`, toolCallsIssued: 0, failures: [], parsed: {} },
    }
  })
}

describe('parseFindings', () => {
  it('extracts from a fenced json block', async () => {
    const text = 'Here are the findings:\n```json\n[{"severity":"obvious_fix","title":"X"}]\n```\nThat is all.'
    const out = svc.parseFindings(text)
    expect(out).toHaveLength(1)
    expect(out[0].title).toBe('X')
  })

  it('extracts a bare json array', () => {
    const text = 'preamble [{"severity":"improvement","title":"Y"}] postamble'
    const out = svc.parseFindings(text)
    expect(out).toHaveLength(1)
  })

  it('returns [] on parse error', () => {
    expect(svc.parseFindings('[not valid json')).toEqual([])
  })

  it('filters out entries missing severity or title', () => {
    const text = '[{"title":"no sev"},{"severity":"obvious_fix","title":"ok"}]'
    expect(svc.parseFindings(text)).toHaveLength(1)
  })
})

describe('routeFindings', () => {
  it('routes obvious_fix to tasks, improvement/suggestion to proposals, rest skipped', () => {
    const findings = [
      { severity: 'obvious_fix', title: 'A' },
      { severity: 'improvement', title: 'B' },
      { severity: 'suggestion', title: 'C' },
      { severity: 'noise', title: 'D' },
      { severity: 'info', title: 'E' },
    ]
    const r = svc.routeFindings(findings, {})
    expect(r.tasks).toHaveLength(1)
    expect(r.proposals).toHaveLength(2)
    expect(r.skipped).toHaveLength(2)
  })
})

describe('assemblePrompt', () => {
  it('injects {project_path} and appends context block', () => {
    const out = svc.assemblePrompt({
      persona: 'You are Tester.',
      reviewPrompt: 'Review at `{project_path}`.',
      context: { project_path: '/x/y', recent_tasks: [{ title: 'T1' }], recent_deliverables: [] },
    })
    expect(out).toMatch(/You are Tester/)
    expect(out).toMatch(/Review at `\/x\/y`/)
    expect(out).toMatch(/Recent tasks/)
  })
})

describe('reviewProject', () => {
  it('creates tasks for obvious_fix and proposals for improvement findings', async () => {
    insertProject('pRev1')
    stubSpecialistFindings({
      stitch: [{ severity: 'obvious_fix', title: 'Split HomePage', recommendation: 'Split into Hero + Features', evidence: 'HomePage.tsx:812' }],
      rift: [{ severity: 'improvement', title: 'Add AuthService tests', recommendation: 'Add 3 unit tests', evidence: 'services/auth.ts' }],
      nova: [{ severity: 'noise', title: 'Minor spacing', recommendation: 'small' }],
      echo: [{ severity: 'info', title: 'README present', recommendation: 'n/a' }],
    })
    const res = await svc.reviewProject('pRev1')
    expect(res.ok).toBe(true)
    expect(res.summary.tasks_created).toBe(1)
    expect(res.summary.proposals_created).toBe(1)
    expect(res.summary.skipped_low_signal).toBe(2)
    expect(res.summary.specialist_errors).toHaveLength(0)
  })

  it('dedupes a matching existing proposal via attach_evidence', async () => {
    insertProject('pRev2')
    // Pre-seed a pending dex_project_review proposal with near-identical title
    sqlite.getDb().prepare(
      `INSERT INTO proposals (id, title, type, source, summary, target_project_id, status, created_at)
       VALUES ('existing-1','Split HomePage component','project_enhancement','dex_project_review','Split HomePage','pRev2','pending', datetime('now'))`,
    ).run()
    stubSpecialistFindings({
      stitch: [{ severity: 'improvement', title: 'Split HomePage component', recommendation: 'Split it' }],
      rift: [], nova: [], echo: [],
    })
    const res = await svc.reviewProject('pRev2')
    expect(res.ok).toBe(true)
    expect(res.summary.proposals_created).toBe(0)
    expect(res.summary.proposals_attached).toBe(1)
    const count = sqlite.getDb().prepare(`SELECT COUNT(*) AS n FROM proposals WHERE target_project_id = 'pRev2'`).get()
    expect(count.n).toBe(1)
  })

  it('returns an error for unknown project', async () => {
    const res = await svc.reviewProject('ghost')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/project_not_found/)
  })

  it('records specialist errors without failing the whole run', async () => {
    insertProject('pRev3')
    subAgent.invokeSubAgent.mockImplementation(async ({ agentKey }: any) => {
      if (agentKey === 'stitch') return { ok: false, actionId: '', reason: 'spawn', error: 'boom' }
      const findings = [{ severity: 'obvious_fix', title: `${agentKey}-task`, recommendation: 'fix it' }]
      return { ok: true, actionId: `a-${agentKey}`, output: { summary: JSON.stringify(findings) } }
    })
    const res = await svc.reviewProject('pRev3')
    expect(res.ok).toBe(true)
    expect(res.summary.specialist_errors.length).toBeGreaterThanOrEqual(1)
    expect(res.summary.tasks_created).toBe(3) // rift + nova + echo
  })
})
