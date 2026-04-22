/**
 * P2b commit 1 — workflowPresets orchestrator.
 *
 * Verifies:
 *   - getPresets() loads the seeded row (post-migration 095) OR the hardcoded
 *     PRESET_DEFAULTS fallback (fresh DB).
 *   - applyPreset() writes every field for each of the 4 bundles, on the
 *     correct tables, and logs PRESET_APPLIED with an accurate diff payload.
 *   - Idempotent — applying twice yields the same state; two ledger rows.
 *   - Partial failure — when an inner service throws, the orchestrator
 *     continues, logs PRESET_PARTIAL, and the `failed` array names the step.
 *   - Unknown preset name is rejected before any write.
 *   - Engine-pin columns on project_stage_settings stay untouched.
 *
 * Spec: docs/dex/phase-2-projects-settings/04-presets.md;
 *       server/services/dex/workflowPresets.js.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let workflowPresets: any
let authorityService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'p2b-workflow-presets-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  workflowPresets = await import('../server/services/dex/workflowPresets.js')
  authorityService = await import('../server/services/dex/authorityService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM notification_preferences').run()
  db.prepare('DELETE FROM authority_rules WHERE scope = ?').run('project')
  db.prepare('DELETE FROM project_stage_settings').run()
  db.prepare('DELETE FROM audit_log').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare(
    "INSERT INTO projects (id, name, stage, status, build_engine) VALUES ('p1', 'Test', 'spec', 'active', 'openclaw')"
  ).run()
})

// ─── getPresets ──────────────────────────────────────────────────────────

describe('getPresets()', () => {
  it('returns the seeded dex_settings row after migration 095 applied', () => {
    const presets = workflowPresets.getPresets()
    expect(presets.production.autonomy).toBe('manual')
    expect(presets.smoke.timeout.minutes).toBe(45)
    expect(presets.background.notification_mode).toBe('pause_on_issue')
    expect(presets['off-hours'].autonomy).toBe('continuous')
  })

  it('falls back to PRESET_DEFAULTS when dex_settings row is missing', () => {
    sqlite.getDb().prepare("DELETE FROM dex_settings WHERE key = 'workflow_presets'").run()
    const presets = workflowPresets.getPresets()
    expect(presets.production.autonomy).toBe('manual')
    expect(presets.smoke.auto_run_qa_fixes).toBe('auto')
  })
})

// ─── applyPreset — happy paths, one per bundle ──────────────────────────

describe('applyPreset() — happy paths', () => {
  it("'production' writes expected values + logs PRESET_APPLIED", () => {
    const result = workflowPresets.applyPreset('p1', 'production')
    expect(result.ok).toBe(true)
    expect(result.partial).toBe(false)
    expect(result.applied).toEqual(
      expect.arrayContaining(['stage_settings', 'project_patch', 'authority_rule', 'notification_preferences']),
    )
    expect(result.failed).toEqual([])

    const db = sqlite.getDb()
    const project = db.prepare('SELECT dex_autonomy_mode, timeout_minutes, auto_retry_max, reports_mode, qa_block_mode FROM projects WHERE id = ?').get('p1')
    expect(project.dex_autonomy_mode).toBe('manual')
    expect(project.timeout_minutes).toBe(60)
    expect(project.auto_retry_max).toBe(2)
    expect(project.reports_mode).toBe('final_only')
    expect(project.qa_block_mode).toBe('pause_until_authority')

    const testStage = db.prepare("SELECT approval_mode, qa_bug_routing FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'test'").get() as { approval_mode: string; qa_bug_routing: string }
    expect(testStage.approval_mode).toBe('manual')
    expect(testStage.qa_bug_routing).toBe('pause')

    const designStage = db.prepare("SELECT approval_mode, wireframe_mode FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'design'").get() as { approval_mode: string; wireframe_mode: string }
    expect(designStage.approval_mode).toBe('manual')
    expect(designStage.wireframe_mode).toBe('manual')

    const authority = db.prepare(
      "SELECT resolution FROM authority_rules WHERE scope = 'project' AND project_id = 'p1' AND role = 'dex' AND action = 'auto_run_qa_fixes'"
    ).get() as { resolution: string }
    expect(authority.resolution).toBe('escalate')

    const pref = db.prepare("SELECT channels_json, muted FROM notification_preferences WHERE scope = 'project' AND project_id = 'p1'").get() as { channels_json: string; muted: number }
    expect(JSON.parse(pref.channels_json)).toEqual({ app: true, telegram: true, chat: true })
    expect(pref.muted).toBe(0)

    const audit = db.prepare("SELECT event_type, metadata_json FROM audit_log WHERE entity_id = 'p1' AND event_type LIKE 'PRESET%'").get() as { event_type: string; metadata_json: string }
    expect(audit.event_type).toBe('PRESET_APPLIED')
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.preset).toBe('production')
    expect(meta.failed).toEqual([])
  })

  it("'smoke' writes autonomous + auto approvals + 45m timeout + silent notifications", () => {
    const result = workflowPresets.applyPreset('p1', 'smoke')
    expect(result.ok).toBe(true)

    const db = sqlite.getDb()
    const project = db.prepare('SELECT dex_autonomy_mode, timeout_minutes, reports_mode, qa_block_mode FROM projects WHERE id = ?').get('p1')
    expect(project.dex_autonomy_mode).toBe('autonomous')
    expect(project.timeout_minutes).toBe(45)
    expect(project.reports_mode).toBe('every_stage')
    expect(project.qa_block_mode).toBe('auto_fix')

    const testStage = db.prepare("SELECT qa_bug_routing FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'test'").get() as { qa_bug_routing: string }
    expect(testStage.qa_bug_routing).toBe('auto')

    const designStage = db.prepare("SELECT wireframe_mode FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'design'").get() as { wireframe_mode: string }
    expect(designStage.wireframe_mode).toBe('auto')

    const pref = db.prepare("SELECT channels_json FROM notification_preferences WHERE scope = 'project' AND project_id = 'p1'").get() as { channels_json: string }
    expect(JSON.parse(pref.channels_json)).toEqual({ app: true, telegram: false, chat: false })

    const authority = db.prepare(
      "SELECT resolution FROM authority_rules WHERE project_id = 'p1' AND action = 'auto_run_qa_fixes'"
    ).get() as { resolution: string }
    expect(authority.resolution).toBe('auto')
  })

  it("'background' leaves wireframe_mode + auto_run_qa_fixes untouched", () => {
    // Seed the design stage + authority to prove background doesn't clobber them.
    sqlite.getDb().prepare(
      "INSERT INTO project_stage_settings (id, project_id, stage, approval_mode, wireframe_mode) VALUES (?, 'p1', 'design', 'manual', 'manual')"
    ).run('pss-design-preseed')
    authorityService.upsertByCompositeKey({
      scope: 'project', project_id: 'p1', role: 'dex', action: 'auto_run_qa_fixes', resolution: 'escalate', created_by: 'ceo',
    })

    const result = workflowPresets.applyPreset('p1', 'background')
    expect(result.ok).toBe(true)

    const db = sqlite.getDb()
    const project = db.prepare('SELECT timeout_minutes, auto_retry_max, qa_block_mode FROM projects WHERE id = ?').get('p1')
    expect(project.timeout_minutes).toBe(240)
    expect(project.auto_retry_max).toBe(3)
    expect(project.qa_block_mode).toBe('auto_fix')

    const designStage = db.prepare("SELECT wireframe_mode FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'design'").get() as { wireframe_mode: string }
    expect(designStage.wireframe_mode).toBe('manual')  // unchanged

    const authority = db.prepare(
      "SELECT resolution FROM authority_rules WHERE project_id = 'p1' AND action = 'auto_run_qa_fixes'"
    ).get() as { resolution: string }
    expect(authority.resolution).toBe('escalate')  // unchanged
  })

  it("'off-hours' writes continuous autonomy + 480m timeout + retry=3", () => {
    const result = workflowPresets.applyPreset('p1', 'off-hours')
    expect(result.ok).toBe(true)

    const project = sqlite.getDb().prepare(
      'SELECT dex_autonomy_mode, timeout_minutes, auto_retry_max FROM projects WHERE id = ?'
    ).get('p1')
    expect(project.dex_autonomy_mode).toBe('continuous')
    expect(project.timeout_minutes).toBe(480)
    expect(project.auto_retry_max).toBe(3)
  })
})

// ─── Engine-pin invariant ───────────────────────────────────────────────

describe('applyPreset() does not touch engine pins', () => {
  it('engine_override + model_override on stage rows stay unchanged', () => {
    // Pre-seed an engine pin on the build stage.
    sqlite.getDb().prepare(
      "INSERT INTO project_stage_settings (id, project_id, stage, approval_mode, engine_override, model_override, min_tier_override) VALUES (?, 'p1', 'build', 'manual', 'claude-code', 'claude-sonnet-4-6', 4)"
    ).run('pss-build-preseed')

    workflowPresets.applyPreset('p1', 'smoke')

    const build = sqlite.getDb().prepare(
      "SELECT engine_override, model_override, min_tier_override, approval_mode FROM project_stage_settings WHERE project_id = 'p1' AND stage = 'build'"
    ).get() as { engine_override: string; model_override: string; min_tier_override: number; approval_mode: string }
    expect(build.engine_override).toBe('claude-code')
    expect(build.model_override).toBe('claude-sonnet-4-6')
    expect(build.min_tier_override).toBe(4)
    // approval_mode updated by Smoke (manual → auto) — sanity.
    expect(build.approval_mode).toBe('auto')
  })

  it('projects.build_engine + default_model stay unchanged', () => {
    sqlite.getDb().prepare(
      "UPDATE projects SET build_engine = 'claude-code', default_model = 'custom-model' WHERE id = 'p1'"
    ).run()

    workflowPresets.applyPreset('p1', 'production')

    const project = sqlite.getDb().prepare(
      "SELECT build_engine, default_model FROM projects WHERE id = 'p1'"
    ).get() as { build_engine: string; default_model: string }
    expect(project.build_engine).toBe('claude-code')
    expect(project.default_model).toBe('custom-model')
  })
})

// ─── Idempotency ────────────────────────────────────────────────────────

describe('applyPreset() idempotency', () => {
  it('re-applying the same preset yields identical DB state; two ledger rows', () => {
    workflowPresets.applyPreset('p1', 'production')
    const snapshotA = snapshotProject('p1')
    workflowPresets.applyPreset('p1', 'production')
    const snapshotB = snapshotProject('p1')
    expect(snapshotB).toEqual(snapshotA)

    const ledger = sqlite.getDb().prepare(
      "SELECT event_type FROM audit_log WHERE entity_id = 'p1' AND event_type = 'PRESET_APPLIED' ORDER BY created_at ASC"
    ).all() as { event_type: string }[]
    expect(ledger).toHaveLength(2)
  })
})

// ─── Partial failure ────────────────────────────────────────────────────

describe('applyPreset() partial failure', () => {
  it('logs PRESET_PARTIAL + populates failed array when an inner step throws', () => {
    const spy = vi.spyOn(authorityService, 'upsertByCompositeKey').mockImplementationOnce(() => {
      throw new Error('Simulated DB lock')
    })

    const result = workflowPresets.applyPreset('p1', 'smoke')
    expect(result.ok).toBe(false)
    expect(result.partial).toBe(true)
    expect(result.applied).toEqual(
      expect.arrayContaining(['stage_settings', 'project_patch', 'notification_preferences']),
    )
    expect(result.failed).toEqual([
      { step: 'authority_rule', error: 'Simulated DB lock' },
    ])

    const audit = sqlite.getDb().prepare(
      "SELECT event_type, metadata_json FROM audit_log WHERE entity_id = 'p1' AND event_type LIKE 'PRESET%' ORDER BY created_at DESC LIMIT 1"
    ).get() as { event_type: string; metadata_json: string }
    expect(audit.event_type).toBe('PRESET_PARTIAL')
    const meta = JSON.parse(audit.metadata_json)
    expect(meta.failed).toEqual([{ step: 'authority_rule', error: 'Simulated DB lock' }])

    spy.mockRestore()
  })
})

// ─── Unknown preset rejection ───────────────────────────────────────────

describe('applyPreset() validation', () => {
  it('throws synchronously before any write when preset name is unknown', () => {
    expect(() => workflowPresets.applyPreset('p1', 'bogus')).toThrow(/Unknown preset/)
    // Assert no side effects.
    const projectRows = sqlite.getDb().prepare("SELECT dex_autonomy_mode, reports_mode FROM projects WHERE id = 'p1'").get() as { dex_autonomy_mode: string; reports_mode: string | null }
    expect(projectRows.dex_autonomy_mode).toBe('manual')  // default from seed
    expect(projectRows.reports_mode).toBeNull()
    const stageCount = (sqlite.getDb().prepare("SELECT COUNT(*) AS n FROM project_stage_settings WHERE project_id = 'p1'").get() as { n: number }).n
    expect(stageCount).toBe(0)
  })
})

function snapshotProject(id: string) {
  const db = sqlite.getDb()
  return {
    project: db.prepare(
      'SELECT dex_autonomy_mode, timeout_minutes, auto_retry_max, reports_mode, qa_block_mode FROM projects WHERE id = ?'
    ).get(id),
    stages: db.prepare(
      'SELECT stage, approval_mode, qa_bug_routing, wireframe_mode FROM project_stage_settings WHERE project_id = ? ORDER BY stage'
    ).all(id),
    authority: db.prepare(
      "SELECT action, resolution FROM authority_rules WHERE scope = 'project' AND project_id = ? AND role = 'dex' ORDER BY action"
    ).all(id),
    preferences: db.prepare(
      "SELECT channels_json, muted FROM notification_preferences WHERE scope = 'project' AND project_id = ?"
    ).all(id),
  }
}
