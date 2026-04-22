/**
 * Integration test: gate-advance paths must fire the completion hook.
 *
 * Before this slice the completion hook (PROJECT_COMPLETED audit +
 * COMPLETION_REVIEW_OFFERED audit + dex chat message) only fired when
 * approveAdvancement ran. Every other production caller goes through
 * directAdvance:
 *   - orchestratorService auto-advance (task-completed + deliverable-approved)
 *   - pipelineExecutor after QA ship recommendation
 *   - StageContent.tsx "Advance" button in the project UI
 *   - e2e smoke harness
 *
 * This test locks in that both paths now route through a shared
 * afterStageAdvance helper so the hook fires on every launch → maintain
 * transition. The completionReportService remains idempotent — calling
 * via either path a second time is a no-op.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync, readFileSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')
const SERVICES_DIR = join(__dirname, '..', 'server', 'services')

let sqlite: any
let gateService: any
let settings: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-gate-hook-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  gateService = await import('../server/services/gateService.js')
  settings = await import('../server/services/dex/settingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM task_deliverables').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare("DELETE FROM audit_log WHERE event_type IN ('PROJECT_COMPLETED','COMPLETION_REVIEW_OFFERED','GATE_APPROVED','GATE_ADVANCE_REQUESTED','AUTO_ADVANCED','STAGE_REPORT_POSTED','STAGE_STANDUP')").run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM projects').run()
  settings.set('completion_review_cadence_dedup_hours', 0)
})

function seedProject(id: string, stage: string, reportsMode: string | null = null) {
  const db = sqlite.getDb()
  if (reportsMode === null) {
    db.prepare(
      "INSERT INTO projects (id, name, stage, status) VALUES (?, ?, ?, 'active')",
    ).run(id, `Project ${id}`, stage)
  } else {
    db.prepare(
      "INSERT INTO projects (id, name, stage, status, reports_mode) VALUES (?, ?, ?, 'active', ?)",
    ).run(id, `Project ${id}`, stage, reportsMode)
  }
}

function seedDoneTask(projectId: string, stage: string, suffix = '1') {
  const db = sqlite.getDb()
  db.prepare(
    "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, 'engineering', ?, ?, 'done', 'medium', 'feature')",
  ).run(`t-${stage}-${suffix}`, projectId, `${stage} task ${suffix}`, stage)
  db.prepare(
    "INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, status) VALUES (?, ?, ?, 'engineering', 'x', 'approved')",
  ).run(`del-${stage}-${suffix}`, `t-${stage}-${suffix}`, projectId)
}

function countAudit(eventType: string, projectId: string): number {
  return sqlite.getDb().prepare(
    'SELECT COUNT(*) AS n FROM audit_log WHERE event_type = ? AND project_id = ?',
  ).get(eventType, projectId).n
}

describe('directAdvance — completion hook fires at launch → maintain', () => {
  it('fires PROJECT_COMPLETED + COMPLETION_REVIEW_OFFERED on launch → maintain', async () => {
    seedProject('pDirect', 'launch')

    const result = await gateService.directAdvance('pDirect', 'smoke auto-advance')
    expect(result.ok).toBe(true)
    expect(result.fromStage).toBe('launch')
    expect(result.toStage).toBe('maintain')

    expect(countAudit('GATE_APPROVED', 'pDirect')).toBe(1)
    expect(countAudit('PROJECT_COMPLETED', 'pDirect')).toBe(1)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pDirect')).toBe(1)
  })

  it('does not fire the completion hook on non-terminal advances (spec → design)', async () => {
    seedProject('pSpec', 'spec')
    // Spec stage needs at least one done task for validateAdvancement
    sqlite.getDb().prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES (?, ?, 'engineering', ?, 'spec', 'done', 'medium', 'feature')",
    ).run('t-spec-1', 'pSpec', 'Spec task')
    sqlite.getDb().prepare(
      "INSERT INTO task_deliverables (id, task_id, project_id, department_id, content, status) VALUES (?, ?, 'pSpec', 'engineering', 'x', 'approved')",
    ).run('del-spec-1', 't-spec-1')

    const result = await gateService.directAdvance('pSpec')
    expect(result.ok).toBe(true)
    expect(result.toStage).toBe('design')

    expect(countAudit('PROJECT_COMPLETED', 'pSpec')).toBe(0)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pSpec')).toBe(0)
  })
})

describe('approveAdvancement — completion hook still fires (regression)', () => {
  it('fires PROJECT_COMPLETED + COMPLETION_REVIEW_OFFERED on launch → maintain', async () => {
    seedProject('pApprove', 'launch')

    const req = gateService.requestAdvancement('pApprove')
    expect(req.ok).toBe(true)

    const result = await gateService.approveAdvancement('pApprove', 'CEO OK')
    expect(result.ok).toBe(true)
    expect(result.toStage).toBe('maintain')

    expect(countAudit('PROJECT_COMPLETED', 'pApprove')).toBe(1)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pApprove')).toBe(1)
  })
})

describe('completion hook is idempotent across paths', () => {
  it('a second directAdvance on an already-completed project is a no-op for the hook', async () => {
    seedProject('pIdem', 'launch')
    await gateService.directAdvance('pIdem')
    expect(countAudit('PROJECT_COMPLETED', 'pIdem')).toBe(1)

    // Second call — project is now at 'maintain'; validateAdvancement returns
    // nextStage='grow'. The hook condition (launch → maintain) won't match, so
    // no duplicate completion audits should appear.
    const result = await gateService.directAdvance('pIdem')
    expect(result.ok).toBe(true) // maintain → grow is legal
    expect(countAudit('PROJECT_COMPLETED', 'pIdem')).toBe(1)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pIdem')).toBe(1)
  })
})

describe("Phase 3a — reports_mode='off'", () => {
  it('launch → maintain does not fire PROJECT_COMPLETED or STAGE_REPORT_POSTED', async () => {
    seedProject('pOff', 'launch', 'off')

    const result = await gateService.directAdvance('pOff')
    expect(result.ok).toBe(true)
    expect(result.toStage).toBe('maintain')

    expect(countAudit('PROJECT_COMPLETED', 'pOff')).toBe(0)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pOff')).toBe(0)
    expect(countAudit('STAGE_REPORT_POSTED', 'pOff')).toBe(0)
    // Standup + gate-approval side-effects still fire — the mode only
    // gates the report hook.
    expect(countAudit('GATE_APPROVED', 'pOff')).toBe(1)
    expect(countAudit('STAGE_STANDUP', 'pOff')).toBe(1)
  })
})

describe("Phase 3a — reports_mode='every_stage'", () => {
  it('spec → design fires one STAGE_REPORT_POSTED, zero PROJECT_COMPLETED', async () => {
    seedProject('pEs1', 'spec', 'every_stage')
    seedDoneTask('pEs1', 'spec')

    const result = await gateService.directAdvance('pEs1')
    expect(result.ok).toBe(true)
    expect(result.toStage).toBe('design')

    expect(countAudit('STAGE_REPORT_POSTED', 'pEs1')).toBe(1)
    expect(countAudit('PROJECT_COMPLETED', 'pEs1')).toBe(0)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pEs1')).toBe(0)

    const meta = JSON.parse(sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'STAGE_REPORT_POSTED' AND project_id = 'pEs1'",
    ).get().metadata_json)
    expect(meta.from_stage).toBe('spec')
    expect(meta.to_stage).toBe('design')
  })

  it('full chain spec→design→build→test→launch→maintain: 4 STAGE_REPORT_POSTED + 1 PROJECT_COMPLETED + 1 COMPLETION_REVIEW_OFFERED', async () => {
    seedProject('pEs2', 'spec', 'every_stage')
    // Each non-launch stage needs a done task + approved deliverable to pass
    // validateAdvancement. Launch has no task requirement.
    for (const stage of ['spec', 'design', 'build', 'test']) {
      seedDoneTask('pEs2', stage)
    }

    for (let i = 0; i < 5; i++) {
      const result = await gateService.directAdvance('pEs2')
      expect(result.ok).toBe(true)
    }

    expect(countAudit('STAGE_REPORT_POSTED', 'pEs2')).toBe(4)
    expect(countAudit('PROJECT_COMPLETED', 'pEs2')).toBe(1)
    expect(countAudit('COMPLETION_REVIEW_OFFERED', 'pEs2')).toBe(1)
  })
})

describe('source-level regression guards', () => {
  const source = readFileSync(join(SERVICES_DIR, 'gateService.js'), 'utf-8')

  it('defines afterStageAdvance helper', () => {
    expect(source).toMatch(/function afterStageAdvance\s*\(/)
  })

  it('approveAdvancement calls afterStageAdvance', () => {
    const approveBlock = source.slice(source.indexOf('export async function approveAdvancement'))
    const endIdx = approveBlock.indexOf('// ─── Reject Advancement')
    expect(approveBlock.slice(0, endIdx)).toMatch(/afterStageAdvance\(/)
  })

  it('directAdvance calls afterStageAdvance', () => {
    const directBlock = source.slice(source.indexOf('export async function directAdvance'))
    expect(directBlock).toMatch(/afterStageAdvance\(/)
  })
})
