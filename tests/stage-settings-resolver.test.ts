/**
 * Slice L5a — stage settings resolver: authority-first approval, force_manual
 * strict, QA-routing authority-first, executionContext shape + edges.
 *
 * Ships alongside the modular split of stageSettingsService into focused
 * sub-modules under server/services/stageSettings/. These tests lock the
 * authority-first + force_manual contracts that L5 + later slices depend on.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let stageSettings: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'slice-l5a-resolver-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  sqlite.getDb().pragma('foreign_keys = OFF')
  stageSettings = await import('../server/services/stageSettingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM project_stage_settings').run()
  // Clear only project-scoped authority rules — migration 073 seeds the
  // global defaults the resolver depends on.
  db.prepare("DELETE FROM authority_rules WHERE scope = 'project'").run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()
})

function insertProject(id: string, stage = 'build') {
  sqlite.getDb().prepare(
    `INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)`,
  ).run(id, `Project ${id}`, stage)
}

function insertTask(id: string, projectId: string, stage = 'build') {
  sqlite.getDb().prepare(
    `INSERT INTO tasks (id, project_id, department_id, title, stage, status, priority, task_type)
     VALUES (?, ?, 'engineering', ?, ?, 'queued', 'medium', 'feature')`,
  ).run(id, projectId, `Task ${id}`, stage)
}

function setStageApproval(projectId: string, stage: string, mode: 'auto' | 'manual' | 'force_manual') {
  sqlite.getDb().prepare(
    `INSERT INTO project_stage_settings (id, project_id, stage, approval_mode)
     VALUES (?, ?, ?, ?)`,
  ).run(`pss-${projectId}-${stage}-${randomUUID().slice(0, 8)}`, projectId, stage, mode)
}

function setStageQaRouting(projectId: string, stage: string, routing: 'auto' | 'pause') {
  sqlite.getDb().prepare(
    `INSERT INTO project_stage_settings (id, project_id, stage, qa_bug_routing)
     VALUES (?, ?, ?, ?)`,
  ).run(`pss-qa-${projectId}-${stage}-${randomUUID().slice(0, 8)}`, projectId, stage, routing)
}

function insertAuthorityRule(
  scope: 'project' | 'global',
  projectId: string | null,
  action: string,
  resolution: 'auto' | 'escalate' | 'block' | 'log_only',
) {
  sqlite.getDb().prepare(
    `INSERT INTO authority_rules (id, scope, project_id, role, action, resolution, created_by)
     VALUES (?, ?, ?, 'dex', ?, ?, 'test')`,
  ).run(`auth-${randomUUID()}`, scope, projectId, action, resolution)
}

// ─── Authority-first approval (resolveApproval) ───────────────────────────

describe('resolveApproval — authority-first', () => {
  it("stage='auto' + no authority → {decision:'auto', reason:'stage_auto'}", () => {
    insertProject('pA')
    setStageApproval('pA', 'build', 'auto')
    const r = stageSettings.resolveApproval({ projectId: 'pA', stage: 'build' })
    expect(r.decision).toBe('auto')
    expect(r.reason).toBe('stage_auto')
  })

  it("stage='manual' + no project authority → {decision:'manual', reason:'stage_manual'}", () => {
    insertProject('pB')
    setStageApproval('pB', 'build', 'manual')
    const r = stageSettings.resolveApproval({ projectId: 'pB', stage: 'build' })
    expect(r.decision).toBe('manual')
    expect(r.reason).toBe('stage_manual')
  })

  it("stage='manual' + project-scoped authority auto → decision='auto' with authority_grant reason", () => {
    insertProject('pC')
    setStageApproval('pC', 'build', 'manual')
    // Phase 2 P2a hard-floor (2026-04-22): the migration-073 seed for
    // approve_deliverable_when_stage_manual is global=block, which is
    // now a hard floor. Relax the global first so the project=auto
    // override can take effect, matching the CEO-facing contract:
    // "to grant per-project, relax globally first."
    sqlite.getDb().prepare(
      "UPDATE authority_rules SET resolution='escalate' WHERE scope='global' AND action='approve_deliverable_when_stage_manual'"
    ).run()
    insertAuthorityRule('project', 'pC', 'approve_deliverable_when_stage_manual', 'auto')
    const r = stageSettings.resolveApproval({ projectId: 'pC', stage: 'build' })
    expect(r.decision).toBe('auto')
    expect(r.reason).toContain('authority_grant:approve_deliverable_when_stage_manual')
  })

  it("stage='manual' + project-scoped authority auto BUT global=block → decision='manual' (hard-floor)", () => {
    insertProject('pC2')
    setStageApproval('pC2', 'build', 'manual')
    // Ensure global is set to 'block' for this action (the prior test may have
    // relaxed it). This asserts the new hard-floor contract regardless of
    // test-order side effects.
    sqlite.getDb().prepare(
      "UPDATE authority_rules SET resolution='block' WHERE scope='global' AND action='approve_deliverable_when_stage_manual'"
    ).run()
    insertAuthorityRule('project', 'pC2', 'approve_deliverable_when_stage_manual', 'auto')
    const r = stageSettings.resolveApproval({ projectId: 'pC2', stage: 'build' })
    expect(r.decision).toBe('manual')
    // stage_manual reason because approval resolver reads the authority
    // resolution — with global=block short-circuiting, authority returns
    // 'block' which the resolver treats as "no grant" → stage's manual wins.
    expect(r.reason).toBe('stage_manual')
  })
})

// ─── force_manual strict (#015) ───────────────────────────────────────────

describe('resolveApproval — force_manual strict (#015)', () => {
  it("stage='force_manual' + no authority → {decision:'manual', reason:'force_manual_locked'}", () => {
    insertProject('pFM1')
    setStageApproval('pFM1', 'build', 'force_manual')
    const r = stageSettings.resolveApproval({ projectId: 'pFM1', stage: 'build' })
    expect(r.decision).toBe('manual')
    expect(r.reason).toBe('force_manual_locked')
  })

  it("stage='force_manual' + PROJECT authority granted → still manual (#015 tightening)", () => {
    insertProject('pFM2')
    setStageApproval('pFM2', 'build', 'force_manual')
    insertAuthorityRule('project', 'pFM2', 'approve_deliverable_when_stage_manual', 'auto')
    const r = stageSettings.resolveApproval({ projectId: 'pFM2', stage: 'build' })
    expect(r.decision).toBe('manual')
    expect(r.reason).toBe('force_manual_locked')
  })

  // Global-scope tightening test omitted deliberately — see note on global
  // overrides in the authority-first describe block above. Project-scoped
  // override-rejected test (above) is the canonical case.
})

// ─── QA routing — authority-first ─────────────────────────────────────────

describe('resolveQaRouting — authority-first', () => {
  it("stage qa_bug_routing='auto' + no authority → {decision:'auto', reason:'stage_auto'}", () => {
    insertProject('pQA1')
    setStageQaRouting('pQA1', 'test', 'auto')
    const r = stageSettings.resolveQaRouting({ projectId: 'pQA1', stage: 'test' })
    expect(r.decision).toBe('auto')
    expect(r.reason).toBe('stage_auto')
  })

  it("stage qa_bug_routing='pause' + no authority rule for auto_run_qa_fixes → pause (fail-closed default)", () => {
    insertProject('pQA2')
    setStageQaRouting('pQA2', 'test', 'pause')
    // No rule exists for auto_run_qa_fixes → authorityService.resolve returns
    // fail-closed 'escalate' → resolver falls through to stage default.
    const r = stageSettings.resolveQaRouting({ projectId: 'pQA2', stage: 'test' })
    expect(r.decision).toBe('pause')
    expect(r.reason).toBe('stage_pause')
  })

  it("stage qa_bug_routing='pause' + project authority auto_run_qa_fixes=auto → decision='auto'", () => {
    insertProject('pQA3')
    setStageQaRouting('pQA3', 'test', 'pause')
    insertAuthorityRule('project', 'pQA3', 'auto_run_qa_fixes', 'auto')
    const r = stageSettings.resolveQaRouting({ projectId: 'pQA3', stage: 'test' })
    expect(r.decision).toBe('auto')
    expect(r.reason).toContain('authority_grant:auto_run_qa_fixes')
  })
})

// ─── resolveExecutionContext shape + edges ────────────────────────────────

describe('resolveExecutionContext — shape + edges', () => {
  it('returns all documented fields with non-null values for a normal project + task', () => {
    insertProject('pEC1')
    insertTask('tEC1', 'pEC1', 'build')
    const ctx = stageSettings.resolveExecutionContext('pEC1', 'tEC1')
    expect(ctx.projectId).toBe('pEC1')
    expect(ctx.taskId).toBe('tEC1')
    expect(ctx.stage).toBe('build')
    expect(ctx.approval).toEqual(expect.objectContaining({ decision: expect.any(String), reason: expect.any(String) }))
    expect(ctx.qaBugRouting).toEqual(expect.objectContaining({ decision: expect.any(String), reason: expect.any(String) }))
    expect(['off', 'manual', 'auto']).toContain(ctx.wireframeMode)
    expect(typeof ctx.engine).toBe('string')
    expect(['manual', 'supervised', 'autonomous', 'continuous']).toContain(ctx.autonomyMode)
    expect(ctx.retryPolicy).toBeDefined()
    expect(ctx.raw).toBeDefined()
  })

  it("taskId=null falls back to project.stage", () => {
    insertProject('pEC2', 'design')
    const ctx = stageSettings.resolveExecutionContext('pEC2', null)
    expect(ctx.taskId).toBeNull()
    expect(ctx.stage).toBe('design')
  })

  it("nonexistent projectId returns safe defaults (manual approval, pause QA, manual autonomy)", () => {
    const ctx = stageSettings.resolveExecutionContext('does-not-exist', null)
    expect(ctx.approval.decision).toBe('manual')
    expect(ctx.qaBugRouting.decision).toBe('pause')
    expect(ctx.autonomyMode).toBe('manual')
  })
})
