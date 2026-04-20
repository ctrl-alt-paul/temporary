/**
 * QA routing on the scheduler path — concern #001 from open-issues.md.
 *
 * Before this slice, processQaCompletion only fired from pipelineExecutor;
 * scheduler-driven QA tasks silently treated Fix Required / Block as Ship.
 * These tests lock in the wiring in taskRunner/qaTask.js so any future
 * refactor that breaks the routing is caught.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let qaTaskModule: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'qa-routing-scheduler-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  qaTaskModule = await import('../server/services/taskRunner/qaTask.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  // Child tables first (NO-ACTION FKs to projects / sessions)
  db.prepare('DELETE FROM task_deliverables').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM projects').run()
})

function seedProject(id: string, stage: string, projectPath: string) {
  sqlite.getDb().prepare(
    "INSERT INTO projects (id, name, stage, status, path) VALUES (?, ?, ?, 'active', ?)",
  ).run(id, `Project ${id}`, stage, projectPath)
}

function seedQaTask(id: string, projectId: string, qaRound = 1) {
  sqlite.getDb().prepare(
    `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type, qa_round)
     VALUES (?, ?, 'qa', ?, 'test', 'done', 'high', 'feature', ?)`,
  ).run(id, projectId, `QA smoke pass`, qaRound)
}

function writeQaReport(projectPath: string, round: number, recommendation: string, bugFixes: any[] | null) {
  const qaDir = join(projectPath, 'docs', 'qa')
  mkdirSync(qaDir, { recursive: true })
  const emoji = recommendation === 'ship' ? '✅' : recommendation === 'fix_required' ? '🟡' : '🔴'
  const recLabel = recommendation === 'ship' ? 'Ship' : recommendation === 'fix_required' ? 'Fix Required' : 'Block'
  let content = `# QA Report\n\n## Summary\nRecommendation: ${recLabel} ${emoji}\n`
  if (bugFixes !== null) {
    content += `\n<!--BUG_FIXES\n${JSON.stringify(bugFixes, null, 2)}\nBUG_FIXES-->\n`
  }
  writeFileSync(join(qaDir, `round-${round}.md`), content, 'utf8')
}

describe('routeQaRecommendation — ship path', () => {
  it('advances test → launch when QA says Ship ✅', async () => {
    const projectPath = join(tmpDir, 'proj-ship')
    seedProject('pShip', 'test', projectPath)
    seedQaTask('t-qa-ship', 'pShip')
    writeQaReport(projectPath, 1, 'ship', null)

    await qaTaskModule.__test__.routeQaRecommendation('pShip', 't-qa-ship', projectPath)

    // Stage advanced
    const project = sqlite.getDb().prepare('SELECT stage FROM projects WHERE id = ?').get('pShip')
    expect(project.stage).toBe('launch')

    // Audit trail present
    const audits = sqlite.getDb().prepare(
      "SELECT event_type FROM audit_log WHERE project_id = 'pShip' ORDER BY created_at",
    ).all()
    const types = audits.map((a: any) => a.event_type)
    expect(types).toContain('QA_RECOMMENDATION_PARSED')
    expect(types).toContain('GATE_APPROVED')
  })
})

describe('routeQaRecommendation — pause path (Fix Required)', () => {
  it('creates fix + re-test tasks, does NOT advance the gate', async () => {
    const projectPath = join(tmpDir, 'proj-fix')
    seedProject('pFix', 'test', projectPath)
    seedQaTask('t-qa-fix', 'pFix')
    writeQaReport(projectPath, 1, 'fix_required', [
      {
        title: 'Fix NaN rendering on malformed API response',
        department_id: 'engineering',
        priority: 'medium',
        description: 'Validate weather payload fields before rendering; show error state on missing temperature_2m.',
      },
    ])

    await qaTaskModule.__test__.routeQaRecommendation('pFix', 't-qa-fix', projectPath)

    // Stage UNCHANGED — must not advance on Fix Required
    const project = sqlite.getDb().prepare('SELECT stage FROM projects WHERE id = ?').get('pFix')
    expect(project.stage).toBe('test')

    // Bug-fix task created at build stage
    const buildTasks = sqlite.getDb().prepare(
      "SELECT title, stage, department_id, qa_round FROM tasks WHERE project_id = 'pFix' AND stage = 'build'",
    ).all()
    expect(buildTasks.length).toBeGreaterThanOrEqual(1)
    expect(buildTasks[0].department_id).toBe('engineering')

    // Re-test QA task created at test stage (round 2)
    const retestTasks = sqlite.getDb().prepare(
      "SELECT title, qa_round FROM tasks WHERE project_id = 'pFix' AND stage = 'test' AND qa_round = 2",
    ).all()
    expect(retestTasks.length).toBe(1)

    // QA_RECOMMENDATION_PARSED audit present with action=pause
    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'QA_RECOMMENDATION_PARSED' AND project_id = 'pFix'",
    ).get()
    expect(audit).toBeTruthy()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.action).toBe('pause')
    expect(meta.recommendation).toBe('fix_required')
    expect(meta.bugCount).toBeGreaterThanOrEqual(1)

    // No GATE_APPROVED
    const gate = sqlite.getDb().prepare(
      "SELECT id FROM audit_log WHERE event_type = 'GATE_APPROVED' AND project_id = 'pFix'",
    ).get()
    expect(gate).toBeFalsy()
  })
})

describe('routeQaRecommendation — pause path (Block)', () => {
  it('creates fix tasks but refuses to advance', async () => {
    const projectPath = join(tmpDir, 'proj-block')
    seedProject('pBlock', 'test', projectPath)
    seedQaTask('t-qa-block', 'pBlock')
    writeQaReport(projectPath, 1, 'block', [
      {
        title: 'Critical: auth bypass in login flow',
        department_id: 'engineering',
        priority: 'high',
        description: 'Fix the token validation gap. Cannot ship with this open.',
      },
    ])

    await qaTaskModule.__test__.routeQaRecommendation('pBlock', 't-qa-block', projectPath)

    const project = sqlite.getDb().prepare('SELECT stage FROM projects WHERE id = ?').get('pBlock')
    expect(project.stage).toBe('test')

    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'QA_RECOMMENDATION_PARSED' AND project_id = 'pBlock'",
    ).get()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.action).toBe('pause')
    expect(meta.recommendation).toBe('block')
  })
})

describe('routeQaRecommendation — unknown / missing report', () => {
  it('pauses with reason when report file does not exist', async () => {
    const projectPath = join(tmpDir, 'proj-missing')
    seedProject('pMissing', 'test', projectPath)
    seedQaTask('t-qa-missing', 'pMissing')
    // no writeQaReport — file absent

    await qaTaskModule.__test__.routeQaRecommendation('pMissing', 't-qa-missing', projectPath)

    const project = sqlite.getDb().prepare('SELECT stage FROM projects WHERE id = ?').get('pMissing')
    expect(project.stage).toBe('test')

    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'QA_RECOMMENDATION_PARSED' AND project_id = 'pMissing'",
    ).get()
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.action).toBe('pause')
    expect(meta.reason).toMatch(/report not found/i)
  })
})

describe('routeQaRecommendation — non-QA task is a no-op', () => {
  it('returns without effect when the task is not a QA task', async () => {
    const projectPath = join(tmpDir, 'proj-notqa')
    seedProject('pNotQa', 'test', projectPath)
    sqlite.getDb().prepare(
      "INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type) VALUES ('t-eng', 'pNotQa', 'engineering', 'build', 'test', 'done', 'medium', 'feature')",
    ).run()

    await qaTaskModule.__test__.routeQaRecommendation('pNotQa', 't-eng', projectPath)

    const project = sqlite.getDb().prepare('SELECT stage FROM projects WHERE id = ?').get('pNotQa')
    expect(project.stage).toBe('test')

    const audit = sqlite.getDb().prepare(
      "SELECT metadata_json FROM audit_log WHERE event_type = 'QA_RECOMMENDATION_PARSED' AND project_id = 'pNotQa'",
    ).get()
    // Audit should still fire with action=continue (processQaCompletion short-circuits)
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.action).toBe('continue')
  })
})
