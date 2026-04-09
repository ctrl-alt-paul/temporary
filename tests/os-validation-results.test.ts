/**
 * OS validation results layer tests — Phase 3 Task 03.
 * Covers migration 041, repo CRUD, service validation, JSON serialisation
 * round-trip, multiple results per attempt, FK cascade on attempt delete,
 * status + classification aggregate breakdowns.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let svc: typeof import('../server/services/osValidationResultService.js')
let evidence: typeof import('../server/services/osEvidenceService.js')
let defService: typeof import('../server/services/osDefinitionService.js')
let resultRepo: typeof import('../server/repos/osValidationResultRepo.js')
let attemptRepo: typeof import('../server/repos/osAttemptRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-vr-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  svc = await import('../server/services/osValidationResultService.js')
  evidence = await import('../server/services/osEvidenceService.js')
  defService = await import('../server/services/osDefinitionService.js')
  resultRepo = await import('../server/repos/osValidationResultRepo.js')
  attemptRepo = await import('../server/repos/osAttemptRepo.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_validation_results')
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

let counter = 0
function makeAttempt() {
  return evidence.startAttempt({
    source_type: 'task',
    source_id: `task-${++counter}`,
    project_id: 'p1',
  })
}
function makeValidationDef() {
  return defService.createDefinition({
    definition_type: 'validation',
    key: `validation/test-${++counter}`,
    title: 'Test validation',
    owner_domain: 'engineering',
  })
}

// ─── Migration ──────────────────────────────────────────────────────────────

describe('migration 041 — os_validation_results', () => {
  it('creates the table', () => {
    const exists = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='os_validation_results'"
    ).get()
    expect(exists).toBeTruthy()
  })

  it('rejects invalid status via CHECK', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    expect(() => db.prepare(
      `INSERT INTO os_validation_results (id, attempt_id, validation_definition_id, status)
       VALUES ('x', ?, ?, 'made_up')`
    ).run(a.id, def.id)).toThrow()
  })

  it('rejects invalid classification via CHECK', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    expect(() => db.prepare(
      `INSERT INTO os_validation_results (id, attempt_id, validation_definition_id, status, classification)
       VALUES ('x', ?, ?, 'passed', 'made_up')`
    ).run(a.id, def.id)).toThrow()
  })
})

// ─── recordResult ───────────────────────────────────────────────────────────

describe('osValidationResultService.recordResult', () => {
  it('persists a structured result with all fields round-tripping', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    const result = svc.recordResult({
      attempt_id: a.id,
      validation_definition_id: def.id,
      status: 'failed',
      classification: 'playbook_gap',
      alignment_score: 0.42,
      confidence_score: 0.88,
      summary: 'Tests passed but README missing',
      deviations: [{ field: 'readme', expected: 'present', actual: 'missing' }],
      missing_evidence: [{ kind: 'doc', name: 'README.md' }],
      recommended_action: { kind: 'edit_playbook', target: 'engineering/readme', reason: 'tighten check' },
    })
    expect(result.id).toBeTruthy()
    expect(result.status).toBe('failed')
    expect(result.classification).toBe('playbook_gap')
    expect(result.alignment_score).toBeCloseTo(0.42)
    expect(result.confidence_score).toBeCloseTo(0.88)
    expect(JSON.parse(result.deviations_json)[0].field).toBe('readme')
    expect(JSON.parse(result.missing_evidence_json)[0].name).toBe('README.md')
    expect(JSON.parse(result.recommended_action_json).target).toBe('engineering/readme')
  })

  it('omits classification cleanly when not supplied', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    const result = svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed',
    })
    expect(result.classification).toBeNull()
    expect(result.deviations_json).toBeNull()
  })

  it('rejects unknown attempt_id', () => {
    const def = makeValidationDef()
    expect(() => svc.recordResult({
      attempt_id: 'nope', validation_definition_id: def.id, status: 'passed',
    })).toThrow(/attempt not found/)
  })

  it('rejects unknown validation_definition_id', () => {
    const a = makeAttempt()
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: 'nope', status: 'passed',
    })).toThrow(/definition not found/)
  })

  it('rejects definition that is not type=validation', () => {
    const a = makeAttempt()
    const playbook = defService.createDefinition({
      definition_type: 'playbook', key: `pb-${counter}`, title: 'pb',
    })
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: playbook.id, status: 'passed',
    })).toThrow(/type='validation'/)
  })

  it('rejects alignment_score outside [0, 1]', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed', alignment_score: 1.5,
    })).toThrow(/alignment_score must be between 0 and 1/)
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed', alignment_score: -0.1,
    })).toThrow(/alignment_score must be between 0 and 1/)
  })

  it('rejects confidence_score outside [0, 1] and non-numeric values', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed', confidence_score: 2,
    })).toThrow(/confidence_score must be between 0 and 1/)
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed', confidence_score: 'high' as any,
    })).toThrow(/confidence_score must be a number/)
  })

  it('accepts boundary values 0 and 1', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    const r = svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'passed',
      alignment_score: 0, confidence_score: 1,
    })
    expect(r.alignment_score).toBe(0)
    expect(r.confidence_score).toBe(1)
  })

  it('rejects invalid status and invalid classification', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'bogus' as any,
    })).toThrow(/status must be one of/)
    expect(() => svc.recordResult({
      attempt_id: a.id, validation_definition_id: def.id, status: 'failed', classification: 'made_up' as any,
    })).toThrow(/classification must be one of/)
  })

  it('supports multiple results per attempt from different definitions', () => {
    const a = makeAttempt()
    const def1 = makeValidationDef()
    const def2 = makeValidationDef()
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def1.id, status: 'passed' })
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def2.id, status: 'failed', classification: 'execution_issue' })
    const all = svc.getResultsForAttempt(a.id)
    expect(all.length).toBe(2)
    const byDef = new Set(all.map((r: any) => r.validation_definition_id))
    expect(byDef.size).toBe(2)
  })
})

// ─── queries ────────────────────────────────────────────────────────────────

describe('osValidationResultService queries', () => {
  it('getResultsForAttempt returns oldest first', async () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'passed', summary: 'first' })
    await new Promise(r => setTimeout(r, 1100))
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'failed', summary: 'second' })
    const all = svc.getResultsForAttempt(a.id)
    expect(all[0].summary).toBe('first')
    expect(all[1].summary).toBe('second')
  })

  it('getResultsForDefinition filters by status and classification', () => {
    const def = makeValidationDef()
    const a1 = makeAttempt()
    const a2 = makeAttempt()
    const a3 = makeAttempt()
    svc.recordResult({ attempt_id: a1.id, validation_definition_id: def.id, status: 'passed' })
    svc.recordResult({ attempt_id: a2.id, validation_definition_id: def.id, status: 'failed', classification: 'execution_issue' })
    svc.recordResult({ attempt_id: a3.id, validation_definition_id: def.id, status: 'failed', classification: 'playbook_gap' })

    expect(svc.getResultsForDefinition(def.id).length).toBe(3)
    expect(svc.getResultsForDefinition(def.id, { status: 'failed' }).length).toBe(2)
    expect(svc.getResultsForDefinition(def.id, { classification: 'playbook_gap' }).length).toBe(1)
  })

  it('getResultsForAttempt and getResultsForDefinition both 404 on unknown id', () => {
    expect(() => svc.getResultsForAttempt('nope')).toThrow(/attempt not found/)
    expect(() => svc.getResultsForDefinition('nope')).toThrow(/definition not found/)
  })
})

// ─── aggregate breakdowns ──────────────────────────────────────────────────

describe('osValidationResultService aggregates', () => {
  it('getStatusBreakdown computes counts and pass/failure rate', () => {
    const def = makeValidationDef()
    for (let i = 0; i < 6; i++) {
      const a = makeAttempt()
      const status = i < 3 ? 'passed' : i < 5 ? 'failed' : 'partial'
      svc.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status })
    }
    const breakdown = svc.getStatusBreakdown(def.id)
    expect(breakdown.counts).toEqual({ passed: 3, failed: 2, partial: 1, not_evaluable: 0 })
    expect(breakdown.total).toBe(6)
    expect(breakdown.pass_rate).toBeCloseTo(0.5)
    expect(breakdown.failure_rate).toBeCloseTo(2 / 6)
  })

  it('getStatusBreakdown returns null rates when no results exist', () => {
    const def = makeValidationDef()
    const breakdown = svc.getStatusBreakdown(def.id)
    expect(breakdown.total).toBe(0)
    expect(breakdown.pass_rate).toBeNull()
    expect(breakdown.failure_rate).toBeNull()
  })

  it('getClassificationBreakdown counts each drift type and excludes NULL', () => {
    const def = makeValidationDef()
    const cases = [
      'execution_issue', 'execution_issue',
      'playbook_gap',
      'validation_gap',
      'prompt_gap',
      'infra_issue',
      null, null,
    ]
    for (const c of cases) {
      const a = makeAttempt()
      svc.recordResult({
        attempt_id: a.id, validation_definition_id: def.id,
        status: 'failed', classification: c as any ?? undefined,
      })
    }
    const breakdown = svc.getClassificationBreakdown(def.id)
    expect(breakdown.counts).toEqual({
      execution_issue: 2, playbook_gap: 1, validation_gap: 1,
      prompt_gap: 1, infra_issue: 1,
    })
    expect(breakdown.total_classified).toBe(6)
  })
})

// ─── FK cascade + integrity ────────────────────────────────────────────────

describe('FK behaviour', () => {
  it('cascades validation results when their attempt is deleted', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'passed' })
    expect(resultRepo.findByAttemptId(a.id).length).toBe(1)
    attemptRepo.deleteById(a.id)
    expect(resultRepo.findByAttemptId(a.id).length).toBe(0)
  })

  it('refuses to delete a validation definition that still has results', () => {
    const a = makeAttempt()
    const def = makeValidationDef()
    svc.recordResult({ attempt_id: a.id, validation_definition_id: def.id, status: 'passed' })
    // ON DELETE RESTRICT — direct repo delete should throw a FK constraint error
    expect(() => db.prepare('DELETE FROM os_definitions WHERE id = ?').run(def.id)).toThrow()
  })
})
