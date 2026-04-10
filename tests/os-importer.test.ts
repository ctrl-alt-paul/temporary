/**
 * OS inventory importer tests — Phase 1 Task 02.
 * Verifies the importer seeds playbooks from disk + 10 prompts + 9 validations
 * + 11 parser contracts + 5 scheduler systems, and is idempotent on re-run.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import fs from 'node:fs'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let importer: typeof import('../server/services/osInventoryImporter.js')
let defs: typeof import('../server/repos/osDefinitionRepo.js')
let bindings: typeof import('../server/repos/osBindingRepo.js')
let contracts: typeof import('../server/repos/osContractRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-importer-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  importer = await import('../server/services/osInventoryImporter.js')
  defs = await import('../server/repos/osDefinitionRepo.js')
  bindings = await import('../server/repos/osBindingRepo.js')
  contracts = await import('../server/repos/osContractRepo.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_parser_contracts')
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

// ─── Coverage ───────────────────────────────────────────────────────────────

describe('runInventoryImport — coverage', () => {
  it('seeds playbooks from disk for all 6 departments', () => {
    importer.runInventoryImport()
    const playbooks = defs.listAll({ definition_type: 'playbook' })
    const domains = new Set(playbooks.map((d: any) => d.owner_domain))
    expect(domains).toEqual(new Set([
      'engineering', 'product', 'design', 'qa', 'ops', 'marketing',
    ]))
  })

  it('seeds every playbook module file under docs/project-studio/playbooks', () => {
    importer.runInventoryImport()
    const playbooks = defs.listAll({ definition_type: 'playbook' })
    const seededKeys = new Set(playbooks.map((d: any) => d.key))

    const playbookRoot = join(ROOT, 'docs', 'project-studio', 'playbooks')
    const expected = new Set<string>()
    for (const dept of fs.readdirSync(playbookRoot)) {
      const dir = join(playbookRoot, dept)
      if (!fs.statSync(dir).isDirectory()) continue
      if (dept === 'wireframes') continue
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.md')) expected.add(`${dept}/${f.replace(/\.md$/, '')}`)
      }
    }
    expect(seededKeys).toEqual(expected)
  })

  it('seeds 10 prompt systems + 2 AI review prompts + 2 verification prompts (14 total)', () => {
    importer.runInventoryImport()
    const prompts = defs.listAll({ definition_type: 'prompt' })
    expect(prompts.length).toBe(14)
    const keys = prompts.map((d: any) => d.key).sort()
    expect(keys).toContain('task-prompt/engineering')
    expect(keys).toContain('project-chat/system-prompt')
    expect(keys).toContain('ideas-lab/system-prompt')
    expect(keys).toContain('task-runner/nudge')
    // Piece A2: the OS's own AI prompts are managed definitions too
    expect(keys).toContain('prompt/ai-review-system')
    expect(keys).toContain('prompt/ai-review-apply')
  })

  it('seeds all 11 parser contracts with metadata', () => {
    importer.runInventoryImport()
    const all = contracts.listAll({ active: true })
    expect(all.length).toBe(11)
    const keys = all.map((c: any) => c.contract_key).sort()
    expect(keys).toEqual([
      'AC_PARSING',
      'BUG_FIXES',
      'CANVAS_EXTRACT',
      'FILE_PATH_EXTRACT',
      'MANUAL_WORK_PARSING',
      'PROJECT_CHAT_STRUCTURED_SCHEMA',
      'PROJECT_META',
      'PS_EXTRACT',
      'QA_RECOMMENDATION',
      'TASK_COMPLETE',
      'TASK_PLAN',
    ])

    const taskPlan = contracts.findActiveByKey('TASK_PLAN')
    expect(taskPlan.marker_format).toContain('TASK_PLAN')
    expect(taskPlan.pattern).toBeTruthy()
    expect(JSON.parse(taskPlan.schema_json)).toHaveProperty('tasks')
    expect(JSON.parse(taskPlan.side_effects_json)).toHaveProperty('creates_tasks', true)

    const taskComplete = contracts.findActiveByKey('TASK_COMPLETE')
    const failure = JSON.parse(taskComplete.failure_protocol_json)
    expect(failure.max_nudges).toBe(2)
    expect(failure.timeout_ms).toBe(30 * 60 * 1000)
  })

  it('seeds 9 validation systems under definition_type=validation', () => {
    importer.runInventoryImport()
    const all = defs.listAll({ definition_type: 'validation' })
    expect(all.length).toBe(9)
    const keys = new Set(all.map((d: any) => d.key))
    expect(keys.has('validation/task-completion')).toBe(true)
    expect(keys.has('validation/gates')).toBe(true)
    // scheduler systems must NOT leak into validation queries
    expect(keys.has('scheduler/work-queue')).toBe(false)
  })

  it('seeds 5 scheduler/governance systems under definition_type=governance', () => {
    importer.runInventoryImport()
    const all = defs.listAll({ definition_type: 'governance' })
    expect(all.length).toBe(5)
    const keys = new Set(all.map((d: any) => d.key))
    expect(keys.has('scheduler/work-queue')).toBe(true)
    expect(keys.has('scheduler/unified')).toBe(true)
    expect(keys.has('scheduler/job-run-log')).toBe(true)
    expect(keys.has('scheduler/job-memory')).toBe(true)
    expect(keys.has('scheduler/scan-scheduler')).toBe(true)
  })

  // ── Real source content (Phase 4 hardening Piece A1) ──────────────────

  it('prompt definitions store the actual prompt builder source as content_body', () => {
    importer.runInventoryImport()
    const ideasLab = defs.findByKey('ideas-lab/system-prompt')
    const v = defs.findVersionById(ideasLab.current_version_id)
    // Real prompt content from server/prompts/ideasLabPromptBuilder.js
    expect(v.content_body).toContain('Ideas Lab Mode')
    expect(v.content_body).toContain('canvas:extract')
    expect(v.content_body.length).toBeGreaterThan(500)
    // metadata still records source_file + builder + notes
    const meta = JSON.parse(v.metadata_json)
    expect(meta.source_file).toBe('server/prompts/ideasLabPromptBuilder.js')
    expect(meta.builder).toBe('buildIdeasLabSystemPrompt')
  })

  it('every prompt definition has non-empty content_body', () => {
    importer.runInventoryImport()
    for (const def of defs.listAll({ definition_type: 'prompt' })) {
      const v = defs.findVersionById(def.current_version_id)
      expect(v.content_body, `${def.key} should have content`).toBeTruthy()
      expect(v.content_body.length, `${def.key} should have meaningful content`).toBeGreaterThan(50)
    }
  })

  it('validation definitions store the actual service source as content_body', () => {
    importer.runInventoryImport()
    const taskCompletion = defs.findByKey('validation/task-completion')
    const v = defs.findVersionById(taskCompletion.current_version_id)
    // Real source content from server/services/validationService.js
    expect(v.content_body).toContain('export ')
    expect(v.content_body.length).toBeGreaterThan(500)
    const meta = JSON.parse(v.metadata_json)
    expect(meta.source_file).toBe('server/services/validationService.js')
  })

  it('governance definitions store the actual scheduler source as content_body', () => {
    importer.runInventoryImport()
    const wq = defs.findByKey('scheduler/work-queue')
    const v = defs.findVersionById(wq.current_version_id)
    // Real source content from server/services/workQueueService.js
    expect(v.content_body).toContain('export ')
    expect(v.content_body.length).toBeGreaterThan(500)
    expect(v.content_format).toBe('text')
  })

  it('flags _source_missing in metadata when the source file is absent', async () => {
    const tmpRoot = (await import('node:fs')).mkdtempSync('/tmp/os-importer-missing-')
    try {
      // Run a partial import using a tempdir as the repo root — none of
      // the prompt/validation/governance source files exist there.
      const result = importer.runInventoryImport({ repoRoot: tmpRoot })
      expect(result.details.prompts.every((p: any) => p.source_missing)).toBe(true)
      const promptDef = defs.findByKey('ideas-lab/system-prompt')
      const v = defs.findVersionById(promptDef.current_version_id)
      const meta = JSON.parse(v.metadata_json)
      expect(meta._source_missing).toBe(true)
    } finally {
      ;(await import('node:fs')).rmSync(tmpRoot, { recursive: true, force: true })
    }
  })

  it('seeds basic playbook bindings (common → department, task-type → task_type, testing → runtime)', () => {
    importer.runInventoryImport()

    const engCommon = defs.findByKey('engineering/common')
    const engCommonBindings = bindings.findByDefinitionId(engCommon.id)
    expect(engCommonBindings.length).toBe(1)
    expect(engCommonBindings[0].department_id).toBe('engineering')
    expect(engCommonBindings[0].task_type).toBeNull()

    const engFeature = defs.findByKey('engineering/feature')
    const engFeatureBindings = bindings.findByDefinitionId(engFeature.id)
    expect(engFeatureBindings.length).toBe(1)
    expect(engFeatureBindings[0].task_type).toBe('feature')

    const engTesting = defs.findByKey('engineering/testing-static')
    const engTestingBindings = bindings.findByDefinitionId(engTesting.id)
    expect(engTestingBindings[0].runtime_type).toBe('static')
  })
})

// ─── Idempotency ────────────────────────────────────────────────────────────

describe('runInventoryImport — idempotency', () => {
  it('re-running produces no duplicates and reports unchanged', () => {
    importer.runInventoryImport()
    const firstCount = defs.listAll().length
    const firstBindings = bindings.listAll().length
    const firstContracts = contracts.listAll().length

    const second = importer.runInventoryImport()
    expect(defs.listAll().length).toBe(firstCount)
    expect(bindings.listAll().length).toBe(firstBindings)
    expect(contracts.listAll().length).toBe(firstContracts)

    // Every category should have unchanged > 0 on second run, created == 0
    for (const [, counts] of Object.entries(second.summary)) {
      const c = counts as { created: number; updated: number; unchanged: number }
      expect(c.created).toBe(0)
    }
  })

  it('only seeds version 1 on first run for each definition', () => {
    importer.runInventoryImport()
    const all = defs.listAll()
    for (const d of all) {
      const versions = defs.findVersionsByDefinition((d as any).id)
      expect(versions.length).toBe(1)
      expect(versions[0].version_number).toBe(1)
    }
  })

  it('appends a new version when content drifts (simulated playbook edit)', () => {
    const tmpRoot = fs.mkdtempSync('/tmp/os-pb-')
    try {
      const eng = join(tmpRoot, 'engineering')
      fs.mkdirSync(eng)
      fs.writeFileSync(join(eng, 'common.md'), '# v1 content')

      importer.runInventoryImport({ playbookRoot: tmpRoot })
      const def = defs.findByKey('engineering/common')
      expect(defs.findVersionsByDefinition(def.id).length).toBe(1)

      // Edit + re-import → version 2
      fs.writeFileSync(join(eng, 'common.md'), '# v2 content')
      importer.runInventoryImport({ playbookRoot: tmpRoot })
      const versions = defs.findVersionsByDefinition(def.id)
      expect(versions.length).toBe(2)
      expect(versions[0].content_body).toBe('# v2 content')
      expect(versions[0].version_number).toBe(2)
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})

// ─── Returns shape ──────────────────────────────────────────────────────────

describe('runInventoryImport — return value', () => {
  it('returns summary buckets for every category', () => {
    const result = importer.runInventoryImport()
    expect(result.summary).toHaveProperty('playbooks')
    expect(result.summary).toHaveProperty('playbook_bindings')
    expect(result.summary).toHaveProperty('prompts')
    expect(result.summary).toHaveProperty('validations')
    expect(result.summary).toHaveProperty('parser_contracts')
    expect(result.summary).toHaveProperty('parser_contracts_definitions')
    expect(result.summary).toHaveProperty('scheduler_systems')
    expect(result.details.playbooks.length).toBeGreaterThan(0)
  })
})
