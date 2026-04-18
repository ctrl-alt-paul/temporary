/**
 * Phase E Slice 3 — governance + auto-monitor regression tests (Gloworm fixes):
 *   - Three-state stage approval_mode (auto / manual / force_manual)
 *   - approve_gate removed from danger-zone never_allowlistable
 *   - approve_gate tool refuses on force_manual stages even when allowlisted
 *   - planService.decidePlan auto-creates project_completion monitor in
 *     continuous / autonomous mode
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let stageSettings: any
let dangerZoneGate: any
let planService: any
let sessionService: any
let toolRegistry: any
let monitorService: any
let autonomyService: any
let tmpDir: string
let dbPath: string
let sessionId: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-slice3-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  const ac = await import('../server/services/agentConfigService.js')
  ac.loadAll()
  stageSettings = await import('../server/services/stageSettingsService.js')
  dangerZoneGate = await import('../server/services/dex/gates/dangerZoneGate.js')
  planService = await import('../server/services/dex/planService.js')
  sessionService = await import('../server/services/dex/sessionService.js')
  toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
  monitorService = await import('../server/services/dex/monitorService.js')
  autonomyService = await import('../server/services/dex/autonomyService.js')
})

function setAutonomy(projectId: string, mode: string) {
  // Set the legacy column — the autonomy resolver falls back to this when
  // autonomy_json is null, which is what these tests need.
  sqlite.getDb().prepare('UPDATE projects SET dex_autonomy_mode = ? WHERE id = ?').run(mode, projectId)
}

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM dex_monitors').run()
  db.prepare('DELETE FROM work_queue').run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM project_stage_settings').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()
  const session = sessionService.ensureGlobalSession()
  sessionId = session.id
}

function insertProject(id: string, extras: Record<string, any> = {}) {
  const db = sqlite.getDb()
  const base: Record<string, any> = { id, name: `Project ${id}`, stage: 'build', ...extras }
  const cols = Object.keys(base)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO projects (${cols.join(', ')}) VALUES (${placeholders})`).run(...Object.values(base))
}

function insertTask(id: string, projectId: string) {
  sqlite.getDb().prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
    VALUES (?, ?, 'engineering', ?, 'build', 'queued', 'medium', 'feature')
  `).run(id, projectId, `Task ${id}`)
}

function insertStageSetting(projectId: string, stage: string, mode: 'auto' | 'manual' | 'force_manual') {
  sqlite.getDb().prepare(`
    INSERT INTO project_stage_settings (id, project_id, stage, approval_mode)
    VALUES (?, ?, ?, ?)
  `).run(`pss-${projectId}-${stage}`, projectId, stage, mode)
}

beforeEach(() => resetWorld())

// ─── resolveStageApproval (three-state) ──────────────────────────────────

describe('stageSettingsService.resolveStageApproval (spec 08 §6.2)', () => {
  it("auto → decision='auto'", () => {
    insertProject('pA')
    insertStageSetting('pA', 'build', 'auto')
    const r = stageSettings.resolveStageApproval({ projectId: 'pA', stage: 'build' })
    expect(r.decision).toBe('auto')
    expect(r.reason).toBe('stage_auto')
  })

  it("manual → decision='manual' (allowlist cannot override)", () => {
    insertProject('pM')
    insertStageSetting('pM', 'build', 'manual')
    // Even with the allowlist granting approve_deliverable globally, spec
    // 08 §6.2 says stage=manual always queues CEO — the allowlist does NOT
    // override stage approval_mode (reverted from earlier Slice 3 drift).
    dangerZoneGate.setFlag({ scope: 'global', toolName: 'approve_deliverable', enabled: true })
    const r = stageSettings.resolveStageApproval({ projectId: 'pM', stage: 'build' })
    expect(r.decision).toBe('manual')
    dangerZoneGate.setFlag({ scope: 'global', toolName: 'approve_deliverable', enabled: false })
  })

  it("force_manual is treated as manual (legacy alias, same behaviour)", () => {
    insertProject('pFM')
    insertStageSetting('pFM', 'build', 'force_manual')
    const r = stageSettings.resolveStageApproval({ projectId: 'pFM', stage: 'build' })
    expect(r.decision).toBe('manual')
  })
})

// ─── approve_gate stays never-allowlistable per spec 05 §9 / 08h §3.1 ────

describe('dangerZoneGate — approve_gate is never_allowlistable', () => {
  it('approve_gate is in never_allowlistable', () => {
    const r = dangerZoneGate.check('approve_gate', { mode: 'continuous' })
    expect(r.allowed).toBe(false)
    expect(r.reason).toBe('never_allowlistable')
  })

  it('approve_gate cannot be granted even if CEO tries to allowlist it', () => {
    dangerZoneGate.setFlag({ scope: 'global', toolName: 'approve_gate', enabled: true })
    const r = dangerZoneGate.check('approve_gate', { mode: 'continuous' })
    // setFlag still writes the key, but check() still blocks on
    // never_allowlistable — that list wins.
    expect(r.reason).toBe('never_allowlistable')
    dangerZoneGate.setFlag({ scope: 'global', toolName: 'approve_gate', enabled: false })
  })

  it('send_back_stage remains never_allowlistable', () => {
    const r = dangerZoneGate.check('send_back_stage', { mode: 'continuous' })
    expect(r.reason).toBe('never_allowlistable')
  })
})

// ─── approve_gate tool validateInput — only REQ_PROJECT now ──────────────

describe('approve_gate tool validator', () => {
  it('returns ok=true with a valid project_id (toolbelt enforces never_allowlistable at invoke)', () => {
    insertProject('pG1', { stage: 'launch' })
    insertStageSetting('pG1', 'launch', 'manual')
    const approveGate = toolRegistry.findTool('approve_gate')
    const result = approveGate.validateInput({ project_id: 'pG1' })
    expect(result.ok).toBe(true)
  })
})

// ─── auto-monitor on plan approval ───────────────────────────────────────

describe('planService.decidePlan — auto-creates project_completion monitor', () => {
  it('creates a project_completion monitor when autonomy is continuous', async () => {
    insertProject('pAM1', { stage: 'build' })
    insertTask('am1', 'pAM1')
    setAutonomy('pAM1', 'continuous')

    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pAM1',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planService.decidePlan(plan.id, { action: 'approve_execute' })

    const monitors = monitorService.list({ project_id: 'pAM1', kind: 'project_completion' })
    expect(monitors.length).toBeGreaterThanOrEqual(1)
    expect(monitors[0].status).toBe('active')
    expect(monitors[0].expires_at).toBeTruthy()
  })

  it('does NOT create a monitor in manual autonomy (CEO is driving)', async () => {
    insertProject('pAM2', { stage: 'build' })
    insertTask('am2', 'pAM2')
    setAutonomy('pAM2', 'manual')

    const plan = planService.createPlan({
      kind: 'completion', projectId: 'pAM2',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planService.decidePlan(plan.id, { action: 'approve_execute' })

    const monitors = monitorService.list({ project_id: 'pAM2', kind: 'project_completion' })
    expect(monitors.length).toBe(0)
  })

  it('is idempotent — approving a second plan for same project does not create a duplicate', async () => {
    insertProject('pAM3', { stage: 'build' })
    insertTask('am3a', 'pAM3')
    insertTask('am3b', 'pAM3')
    setAutonomy('pAM3', 'continuous')

    const p1 = planService.createPlan({
      kind: 'completion', projectId: 'pAM3',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planService.decidePlan(p1.id, { action: 'approve_execute' })

    const p2 = planService.createPlan({
      kind: 'completion', projectId: 'pAM3',
      intent: { intent: 'complete_project', params: {} }, sessionId,
    })
    planService.decidePlan(p2.id, { action: 'approve_execute' })

    const monitors = monitorService.list({ project_id: 'pAM3', kind: 'project_completion' })
    expect(monitors.filter((m: any) => m.status === 'active').length).toBe(1)
  })
})
