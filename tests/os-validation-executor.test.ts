/**
 * Validation executor tests — Phase 3 Task 04.
 * Covers spec-mode + adapter-mode execution, every check kind, every
 * status outcome (passed / partial / failed / not_evaluable), every
 * classification, missing-evidence handling, and binding resolution.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let executor: typeof import('../server/services/osValidationExecutor.js')
let evidence: typeof import('../server/services/osEvidenceService.js')
let defService: typeof import('../server/services/osDefinitionService.js')
let versionService: typeof import('../server/services/osVersionService.js')
let bindingService: typeof import('../server/services/osBindingService.js')
let resultService: typeof import('../server/services/osValidationResultService.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-vexec-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  executor = await import('../server/services/osValidationExecutor.js')
  evidence = await import('../server/services/osEvidenceService.js')
  defService = await import('../server/services/osDefinitionService.js')
  versionService = await import('../server/services/osVersionService.js')
  bindingService = await import('../server/services/osBindingService.js')
  resultService = await import('../server/services/osValidationResultService.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_validation_results')
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

let counter = 0
function uniqueKey(prefix = 'validation/test') {
  return `${prefix}-${++counter}-${Date.now()}`
}

function makeAttempt(overrides: Record<string, any> = {}) {
  const attempt = evidence.startAttempt({
    source_type: 'task',
    source_id: `task-${++counter}`,
    project_id: 'p1',
    department_id: 'engineering',
    stage: 'build',
    engine_type: 'openclaw',
    ...overrides,
  })
  return attempt
}

/** Create + publish a validation definition with the given check spec. */
function makePublishedValidationDef(checks: any[], opts: { key?: string } = {}) {
  const def = defService.createDefinition({
    definition_type: 'validation',
    key: opts.key ?? uniqueKey(),
    title: 'Test validation',
    owner_domain: 'engineering',
  })
  const v = versionService.createDraft(def.id, {
    content_body: JSON.stringify({ version: 1, checks }),
    content_format: 'json',
  })
  versionService.publishDraft(v.id)
  return defService.getDefinition(def.id)
}

// ─── happy path ────────────────────────────────────────────────────────────

describe('osValidationExecutor — spec mode happy path', () => {
  it('returns status=passed when every check passes', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'file_manifest', storage_type: 'db', content: '[{"path":"a.test.js"}]',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'done',
    })
    const def = makePublishedValidationDef([
      { id: 'has_files',  kind: 'artifact_present', params: { artifact_type: 'file_manifest' } },
      { id: 'has_final',  kind: 'artifact_present', params: { artifact_type: 'final_message' } },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('passed')
    expect(result.classification).toBeNull()
    expect(result.alignment_score).toBeCloseTo(1)
    expect(result.deviations_json).toBeNull()
    expect(result.missing_evidence_json).toBeNull()
  })
})

// ─── failures + classification ─────────────────────────────────────────────

describe('osValidationExecutor — failures and classification', () => {
  it('returns status=failed when no checks pass and at least one fails', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'partial done',
    })
    const def = makePublishedValidationDef([
      {
        id: 'attempt_completed',
        kind: 'attempt_status_equals',
        params: { value: 'completed' },
        classification_on_fail: 'execution_issue',
      },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('failed')
    expect(result.classification).toBe('execution_issue')
    expect(JSON.parse(result.deviations_json)[0].check_id).toBe('attempt_completed')
  })

  it('returns status=partial when some checks pass and some fail', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'file_manifest', storage_type: 'db', content: '[{"path":"a.js"}]',
    })
    const def = makePublishedValidationDef([
      { id: 'has_files', kind: 'artifact_present', params: { artifact_type: 'file_manifest' } },
      {
        id: 'tests_listed',
        kind: 'artifact_excerpt_matches',
        params: { artifact_type: 'file_manifest', pattern: 'test', flags: 'i' },
        classification_on_fail: 'playbook_gap',
      },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('partial')
    expect(result.classification).toBe('playbook_gap')
    expect(result.alignment_score).toBeCloseTo(0.5)
  })

  it.each([
    ['execution_issue'],
    ['playbook_gap'],
    ['validation_gap'],
    ['prompt_gap'],
    ['infra_issue'],
  ])('classifies failures as %s when classification_on_fail is set', (classification) => {
    const a = makeAttempt()
    const def = makePublishedValidationDef([
      {
        id: 'always_fails',
        kind: 'attempt_status_equals',
        params: { value: 'definitely-not-this' },
        classification_on_fail: classification,
      },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.classification).toBe(classification)
  })
})

// ─── missing evidence → not_evaluable / missing_evidence_json ──────────────

describe('osValidationExecutor — missing evidence', () => {
  it('returns status=not_evaluable when every check has missing evidence (no failures, no passes)', () => {
    const a = makeAttempt()
    const def = makePublishedValidationDef([
      { id: 'needs_diff', kind: 'artifact_present', params: { artifact_type: 'git_diff' } },
      { id: 'needs_test_report', kind: 'artifact_present', params: { artifact_type: 'test_report' } },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('not_evaluable')
    const missing = JSON.parse(result.missing_evidence_json)
    expect(missing.length).toBe(2)
    expect(missing[0].check_id).toBe('needs_diff')
  })

  it('counts missing-evidence checks as partial when at least one other check passes', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'ok',
    })
    const def = makePublishedValidationDef([
      { id: 'has_final', kind: 'artifact_present', params: { artifact_type: 'final_message' } },
      { id: 'needs_diff', kind: 'artifact_present', params: { artifact_type: 'git_diff' } },
    ])
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('partial')
    expect(JSON.parse(result.missing_evidence_json).length).toBe(1)
  })

  it('emits zero-check definition as not_evaluable with a clear missing_evidence entry', () => {
    const a = makeAttempt()
    const def = defService.createDefinition({
      definition_type: 'validation', key: uniqueKey(), title: 'Empty',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({ source_file: 'somewhere.js' }), content_format: 'json',
    })
    versionService.publishDraft(v.id)
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('not_evaluable')
    expect(JSON.parse(result.missing_evidence_json)[0].kind).toBe('check_spec')
  })
})

// ─── check kinds ───────────────────────────────────────────────────────────

describe('check runners', () => {
  it('artifact_json_field_equals walks dotted field paths', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'validation_result',
      storage_type: 'db',
      content: '{"summary":{"passed":true,"count":3}}',
    })
    const def = makePublishedValidationDef([
      {
        id: 'nested',
        kind: 'artifact_json_field_equals',
        params: { artifact_type: 'validation_result', field: 'summary.passed', value: true },
      },
    ])
    expect(executor.executeValidation(a.id, { definition_id: def.id }).status).toBe('passed')
  })

  it('cost_below passes for cost under threshold and fails over', () => {
    const a = makeAttempt()
    evidence.completeAttempt(a.id, { cost_usd: 0.05 })
    const cheap = makePublishedValidationDef([
      { id: 'cheap', kind: 'cost_below', params: { threshold: 0.10 } },
    ])
    expect(executor.executeValidation(a.id, { definition_id: cheap.id }).status).toBe('passed')

    const a2 = makeAttempt()
    evidence.completeAttempt(a2.id, { cost_usd: 1.0 })
    const expensive = makePublishedValidationDef([
      { id: 'cheap', kind: 'cost_below', params: { threshold: 0.10 }, classification_on_fail: 'infra_issue' },
    ])
    const result = executor.executeValidation(a2.id, { definition_id: expensive.id })
    expect(result.status).toBe('failed')
    expect(result.classification).toBe('infra_issue')
  })

  it('unknown check kind is rejected by the validator at load time', () => {
    const a = makeAttempt()
    const def = makePublishedValidationDef([
      { id: 'mystery', kind: 'no_such_kind', classification_on_fail: 'validation_gap' },
    ])
    expect(() => executor.executeValidation(a.id, { definition_id: def.id }))
      .toThrow(/check\[0\]\.kind must be one of/)
  })

  it('unparseable JSON content_body falls through to the adapter bridge', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'file_manifest', storage_type: 'db',
      content: '[{"path":"x.test.js"}]',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'validation_result', storage_type: 'db', content: '{"passed":true}',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'done',
    })
    const def = defService.createDefinition({
      definition_type: 'validation', key: 'validation/task-completion', title: 'tc',
    })
    const v = versionService.createDraft(def.id, {
      content_body: 'not valid json {',
      content_format: 'json',
    })
    versionService.publishDraft(v.id)
    // Tolerant parser → null → adapter mode runs the four task-completion checks
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('passed')
  })
})

// ─── adapter mode for the seeded task-completion definition ────────────────

describe('adapter mode — validation/task-completion', () => {
  function makeTaskCompletionDef() {
    const def = defService.createDefinition({
      definition_type: 'validation',
      key: 'validation/task-completion',
      title: 'Task completion',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({ source_file: 'server/services/validationService.js' }),
      content_format: 'json',
    })
    versionService.publishDraft(v.id)
    return defService.getDefinition(def.id)
  }

  it('passes when all four task-completion adapter checks are satisfied', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'file_manifest', storage_type: 'db',
      content: '[{"path":"src/a.js"},{"path":"src/a.test.js"}]',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'validation_result', storage_type: 'db',
      content: '{"passed":true}',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'done',
    })
    const def = makeTaskCompletionDef()
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('passed')
  })

  it('classifies missing test files as execution_issue (partial)', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'file_manifest', storage_type: 'db',
      content: '[{"path":"src/a.js"}]', // no tests
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'validation_result', storage_type: 'db',
      content: '{"passed":true}',
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'done',
    })
    const def = makeTaskCompletionDef()
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('partial')
    expect(result.classification).toBe('execution_issue')
    const dev = JSON.parse(result.deviations_json)
    expect(dev[0].check_id).toBe('tests_present')
  })

  it('handles a totally empty attempt as not_evaluable', () => {
    const a = makeAttempt()
    const def = makeTaskCompletionDef()
    const result = executor.executeValidation(a.id, { definition_id: def.id })
    expect(result.status).toBe('not_evaluable')
    expect(JSON.parse(result.missing_evidence_json).length).toBe(4)
  })
})

// ─── binding resolver mode ─────────────────────────────────────────────────

describe('binding resolver mode', () => {
  it('finds the validation definition via the binding resolver', () => {
    const a = makeAttempt({ department_id: 'engineering' })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'ok',
    })
    const def = makePublishedValidationDef(
      [{ id: 'has_final', kind: 'artifact_present', params: { artifact_type: 'final_message' } }],
      { key: uniqueKey() }
    )
    bindingService.createBinding({
      definition_id: def.id,
      binding_type: 'task_execution',
      department_id: 'engineering',
    })
    const result = executor.executeValidation(a.id, {
      binding_query: { binding_type: 'task_execution', department_id: 'engineering' },
    })
    expect(result.status).toBe('passed')
    expect(result.validation_definition_id).toBe(def.id)
  })

  it('skips bindings that resolve to a non-validation definition', () => {
    const a = makeAttempt({ department_id: 'engineering' })
    // Create a playbook bound to the same scope — resolver should return it
    // but the executor must skip non-validation definitions and find the
    // validation one.
    const playbook = defService.createDefinition({
      definition_type: 'playbook', key: uniqueKey('engineering/feature'), title: 'pb',
    })
    bindingService.createBinding({
      definition_id: playbook.id,
      binding_type: 'task_execution',
      department_id: 'engineering',
      task_type: 'feature',
      priority: 50,
    })
    const validation = makePublishedValidationDef(
      [{ id: 'has_final', kind: 'artifact_present', params: { artifact_type: 'final_message' } }],
      { key: uniqueKey() }
    )
    bindingService.createBinding({
      definition_id: validation.id,
      binding_type: 'task_execution',
      department_id: 'engineering',
      priority: 1, // lower than playbook
    })
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'ok',
    })
    const result = executor.executeValidation(a.id, {
      binding_query: { binding_type: 'task_execution', department_id: 'engineering' },
    })
    expect(result.validation_definition_id).toBe(validation.id)
  })

  it('throws NotFoundError when no binding resolves to a validation definition', () => {
    const a = makeAttempt({ department_id: 'engineering' })
    expect(() => executor.executeValidation(a.id, {
      binding_query: { binding_type: 'task_execution', department_id: 'engineering' },
    })).toThrow(/not found/)
  })
})

// ─── input validation ──────────────────────────────────────────────────────

describe('osValidationExecutor — input validation', () => {
  it('throws NotFoundError for unknown attempt_id', () => {
    const def = makePublishedValidationDef([
      { kind: 'artifact_present', params: { artifact_type: 'final_message' } },
    ])
    expect(() => executor.executeValidation('nope', { definition_id: def.id }))
      .toThrow(/attempt not found/)
  })

  it('throws when given a non-validation definition_id', () => {
    const a = makeAttempt()
    const playbook = defService.createDefinition({
      definition_type: 'playbook', key: uniqueKey('pb'), title: 'pb',
    })
    expect(() => executor.executeValidation(a.id, { definition_id: playbook.id }))
      .toThrow(/expected 'validation'/)
  })

  it('throws when neither definition_id nor binding_query is supplied', () => {
    const a = makeAttempt()
    expect(() => executor.executeValidation(a.id, {}))
      .toThrow(/definition_id or binding_query/)
  })
})

// ─── result is persisted ────────────────────────────────────────────────────

describe('persistence', () => {
  it('every execution writes a row queryable via osValidationResultService', () => {
    const a = makeAttempt()
    evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'ok',
    })
    const def = makePublishedValidationDef([
      { id: 'has_final', kind: 'artifact_present', params: { artifact_type: 'final_message' } },
    ])
    executor.executeValidation(a.id, { definition_id: def.id })
    executor.executeValidation(a.id, { definition_id: def.id })
    const all = resultService.getResultsForAttempt(a.id)
    expect(all.length).toBe(2)
    expect(all.every((r: any) => r.status === 'passed')).toBe(true)
  })
})
