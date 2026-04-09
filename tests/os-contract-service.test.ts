/**
 * OS parser contract service tests — Phase 2 Task 03.
 * Covers the managed lifecycle for parser/marker contracts:
 *  - createContractDefinition (def + draft + inactive contract row)
 *  - publishContract (sync os_parser_contracts row, version becomes immutable)
 *  - findContractByKey (active row + parent definition + current version)
 *  - editContractDraft (single-draft invariant from version service)
 *  - completeness check: every Phase 1 seeded contract has full metadata
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let svc: typeof import('../server/services/osContractService.js')
let importer: typeof import('../server/services/osInventoryImporter.js')
let versionService: typeof import('../server/services/osVersionService.js')
let defRepo: typeof import('../server/repos/osDefinitionRepo.js')
let contractRepo: typeof import('../server/repos/osContractRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-contract-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  svc = await import('../server/services/osContractService.js')
  importer = await import('../server/services/osInventoryImporter.js')
  versionService = await import('../server/services/osVersionService.js')
  defRepo = await import('../server/repos/osDefinitionRepo.js')
  contractRepo = await import('../server/repos/osContractRepo.js')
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

const SAMPLE = {
  contract_key: 'TEST_MARKER',
  title: 'Test marker',
  owner_domain: 'engineering',
  marker_format: '<!--TEST_MARKER-->',
  pattern: '<!--TEST_MARKER-->',
  schema: { foo: 'bar' },
  failure_protocol: { retry: false },
  side_effects: { writes: 'nothing' },
  parsed_by: 'tests/os-contract-service.test.ts',
}

// ─── createContractDefinition ───────────────────────────────────────────────

describe('osContractService.createContractDefinition', () => {
  it('creates a parser_contract definition + first draft version', () => {
    const { definition, version } = svc.createContractDefinition(SAMPLE)
    expect(definition.definition_type).toBe('parser_contract')
    expect(definition.key).toBe('parser-contract/test_marker')
    expect(definition.status).toBe('draft')
    expect(version.version_number).toBe(1)
    expect(version.published_at).toBeNull()
    expect(version.content_format).toBe('json')
    const spec = JSON.parse(version.content_body)
    expect(spec.contract_key).toBe('TEST_MARKER')
    expect(spec.schema).toEqual({ foo: 'bar' })
  })

  it('does not create the contract row until publish', () => {
    svc.createContractDefinition(SAMPLE)
    expect(contractRepo.findActiveByKey('TEST_MARKER')).toBeUndefined()
  })

  it('rejects creating a second active contract for the same key', () => {
    const { version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    expect(() => svc.createContractDefinition(SAMPLE)).toThrow(/already active/)
  })

  it('rejects missing contract_key or title', () => {
    expect(() => svc.createContractDefinition({ ...SAMPLE, contract_key: '' } as any))
      .toThrow(/contract_key/)
    expect(() => svc.createContractDefinition({ ...SAMPLE, title: '' } as any))
      .toThrow(/title/)
  })
})

// ─── publishContract ────────────────────────────────────────────────────────

describe('osContractService.publishContract', () => {
  it('publishes the draft, syncs the contract row, and points definition at it', () => {
    const { definition, version } = svc.createContractDefinition(SAMPLE)
    const result = svc.publishContract(version.id)

    expect(result).toBeTruthy()
    expect(result!.contract.contract_key).toBe('TEST_MARKER')
    expect(result!.contract.active).toBe(1)
    expect(result!.contract.definition_id).toBe(definition.id)
    expect(result!.contract.marker_format).toBe('<!--TEST_MARKER-->')
    expect(JSON.parse(result!.contract.schema_json)).toEqual({ foo: 'bar' })
    expect(JSON.parse(result!.contract.failure_protocol_json)).toEqual({ retry: false })

    const refreshedDef = defRepo.findById(definition.id)
    expect(refreshedDef.status).toBe('published')
    expect(refreshedDef.current_version_id).toBe(version.id)
  })

  it('rejects publishing an already-published version', () => {
    const { version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    expect(() => svc.publishContract(version.id)).toThrow(/already published/)
  })

  it('rejects publishing a draft whose content has neither marker_format nor pattern', async () => {
    const { createDefinition } = await import('../server/services/osDefinitionService.js')
    const def = createDefinition({
      definition_type: 'parser_contract',
      key: 'parser-contract/empty-test',
      title: 'empty',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({ contract_key: 'EMPTY', title: 'Empty contract' }),
      content_format: 'json',
    })
    expect(() => svc.publishContract(v.id))
      .toThrow(/must include marker_format and\/or pattern/)
  })

  it('rejects publishing a draft whose pattern is an invalid regex', async () => {
    const { createDefinition } = await import('../server/services/osDefinitionService.js')
    const def = createDefinition({
      definition_type: 'parser_contract',
      key: 'parser-contract/badregex-test',
      title: 'bad regex',
    })
    const v = versionService.createDraft(def.id, {
      content_body: JSON.stringify({
        contract_key: 'BAD_REGEX',
        title: 'Bad regex',
        pattern: '[unclosed',
      }),
      content_format: 'json',
    })
    expect(() => svc.publishContract(v.id)).toThrow(/not a valid regex/)
  })

  it('rejects publishing a version that does not belong to a parser_contract', async () => {
    const { createDefinition } = await import('../server/services/osDefinitionService.js')
    const def = createDefinition({
      definition_type: 'playbook', key: 'not-a-contract', title: 'x',
    })
    const v = versionService.createDraft(def.id, { content_body: 'x' })
    expect(() => svc.publishContract(v.id)).toThrow(/parser_contract/)
  })

  it('publishing a second version updates the contract row in place', () => {
    const { definition, version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    const firstRow = contractRepo.findActiveByKey('TEST_MARKER')

    // Edit + publish v2 with a different marker_format
    svc.editContractDraft('TEST_MARKER', { marker_format: '<!--TEST_MARKER_V2-->' })
    const draft = versionService.findDraft(definition.id)
    svc.publishContract(draft!.id)

    const secondRow = contractRepo.findActiveByKey('TEST_MARKER')
    expect(secondRow.id).toBe(firstRow.id) // updated in place
    expect(secondRow.marker_format).toBe('<!--TEST_MARKER_V2-->')
    // History preserved on the definition_versions table
    expect(versionService.listVersions(definition.id).length).toBe(2)
  })
})

// ─── findContractByKey ──────────────────────────────────────────────────────

describe('osContractService.findContractByKey', () => {
  it('returns null when no active contract exists', () => {
    expect(svc.findContractByKey('NOPE')).toBeNull()
  })

  it('returns contract + definition + current_version after publish', () => {
    const { version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    const result = svc.findContractByKey('TEST_MARKER')
    expect(result).not.toBeNull()
    expect(result!.definition.key).toBe('parser-contract/test_marker')
    expect(result!.current_version.id).toBe(version.id)
  })
})

// ─── editContractDraft ──────────────────────────────────────────────────────

describe('osContractService.editContractDraft', () => {
  it('creates a new draft from the published spec and applies updates', () => {
    const { definition, version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    const draft = svc.editContractDraft('TEST_MARKER', { pattern: 'NEW_PATTERN' })
    expect(draft.published_at).toBeNull()
    const spec = JSON.parse(draft.content_body)
    expect(spec.pattern).toBe('NEW_PATTERN')
    expect(spec.marker_format).toBe('<!--TEST_MARKER-->') // preserved from previous version
    expect(versionService.listVersions(definition.id).length).toBe(2)
  })

  it('reuses an existing draft instead of creating a duplicate', () => {
    const { definition, version } = svc.createContractDefinition(SAMPLE)
    svc.publishContract(version.id)
    svc.editContractDraft('TEST_MARKER', { pattern: 'A' })
    svc.editContractDraft('TEST_MARKER', { pattern: 'B' })
    const versions = versionService.listVersions(definition.id)
    expect(versions.length).toBe(2) // v1 published + 1 draft
    const draft = versions.find((v: any) => v.published_at === null)
    expect(JSON.parse(draft.content_body).pattern).toBe('B')
  })

  it('throws NotFoundError for an unknown contract_key', () => {
    expect(() => svc.editContractDraft('NOPE', {})).toThrow(/not found/)
  })
})

// ─── deactivateContract ────────────────────────────────────────────────────

describe('osContractService.deactivateContract', () => {
  it('deactivates an active contract row', () => {
    const { version } = svc.createContractDefinition(SAMPLE)
    const { contract } = svc.publishContract(version.id)!
    svc.deactivateContract(contract.id)
    expect(svc.findContractByKey('TEST_MARKER')).toBeNull()
    expect(contractRepo.findById(contract.id).active).toBe(0)
  })

  it('throws NotFoundError for unknown id', () => {
    expect(() => svc.deactivateContract('does-not-exist')).toThrow(/not found/)
  })
})

// ─── completeness: all 11 seeded contracts ─────────────────────────────────

describe('Phase 1 seeded contracts — completeness', () => {
  const REQUIRED_KEYS = [
    'TASK_COMPLETE', 'TASK_PLAN', 'PROJECT_META', 'BUG_FIXES', 'QA_RECOMMENDATION',
    'CANVAS_EXTRACT', 'PS_EXTRACT', 'AC_PARSING', 'FILE_PATH_EXTRACT',
    'MANUAL_WORK_PARSING', 'PROJECT_CHAT_STRUCTURED_SCHEMA',
  ]

  beforeEach(() => {
    importer.runInventoryImport()
  })

  it('exposes all 11 seeded contracts via findContractByKey', () => {
    for (const key of REQUIRED_KEYS) {
      const result = svc.findContractByKey(key)
      expect(result, `missing contract ${key}`).not.toBeNull()
      expect(result!.definition.definition_type).toBe('parser_contract')
    }
  })

  it('every seeded contract has marker_format and is linked to a definition', () => {
    for (const key of REQUIRED_KEYS) {
      const { contract, definition } = svc.findContractByKey(key)!
      expect(contract.marker_format, `${key} missing marker_format`).toBeTruthy()
      expect(contract.definition_id).toBe(definition.id)
    }
  })

  it('structured-marker contracts (TASK_PLAN/PROJECT_META/BUG_FIXES/CANVAS_EXTRACT/PS_EXTRACT/PROJECT_CHAT_STRUCTURED_SCHEMA) have schema_json', () => {
    const STRUCTURED = [
      'TASK_PLAN', 'PROJECT_META', 'BUG_FIXES',
      'CANVAS_EXTRACT', 'PS_EXTRACT', 'PROJECT_CHAT_STRUCTURED_SCHEMA',
    ]
    for (const key of STRUCTURED) {
      const { contract } = svc.findContractByKey(key)!
      expect(contract.schema_json, `${key} missing schema_json`).toBeTruthy()
      const schema = JSON.parse(contract.schema_json)
      expect(schema, `${key} schema must be an object/array`).toBeTruthy()
    }
  })

  it('TASK_COMPLETE has failure_protocol with nudge + timeout config', () => {
    const { contract } = svc.findContractByKey('TASK_COMPLETE')!
    const fp = JSON.parse(contract.failure_protocol_json)
    expect(fp.max_nudges).toBe(2)
    expect(fp.timeout_ms).toBe(30 * 60 * 1000)
  })

  it('TASK_PLAN side_effects record creates_tasks/configures_services/allocates_ports', () => {
    const { contract } = svc.findContractByKey('TASK_PLAN')!
    const se = JSON.parse(contract.side_effects_json)
    expect(se.creates_tasks).toBe(true)
    expect(se.configures_services).toBe(true)
    expect(se.allocates_ports).toBe(true)
  })
})
