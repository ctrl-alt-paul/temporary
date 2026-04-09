/**
 * OS repo CRUD + migration tests for the Validation/Playbooks/Prompts OS Phase 1 foundation.
 * Verifies migration 038 applies cleanly and that all four os_* tables support
 * the create/get/list operations needed by the importer (Task 02) and read-only APIs (Task 03).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { randomUUID } from 'node:crypto'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let defs: typeof import('../server/repos/osDefinitionRepo.js')
let bindings: typeof import('../server/repos/osBindingRepo.js')
let contracts: typeof import('../server/repos/osContractRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-repos-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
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

function makeDefinition(overrides: Record<string, any> = {}) {
  const id = randomUUID()
  defs.create({
    id,
    definition_type: 'playbook',
    key: `engineering/common-${id.slice(0, 8)}`,
    title: 'Engineering Common',
    owner_domain: 'engineering',
    status: 'draft',
    ...overrides,
  })
  return defs.findById(id)
}

// ─── Migration ──────────────────────────────────────────────────────────────

describe('migration 038 — os foundation tables', () => {
  it('creates the os_* foundation tables (Phase 1) and evidence tables (Phase 3)', () => {
    const tableNames = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'os_%'"
    ).all().map((r: any) => r.name).sort()
    expect(tableNames).toEqual([
      'os_artifacts',
      'os_attempts',
      'os_bindings',
      'os_definition_versions',
      'os_definitions',
      'os_parser_contracts',
      'os_validation_results',
    ])
  })

  it('enforces unique os_definitions.key', () => {
    const id1 = randomUUID()
    const id2 = randomUUID()
    defs.create({ id: id1, definition_type: 'playbook', key: 'engineering/common', title: 'A' })
    expect(() =>
      defs.create({ id: id2, definition_type: 'playbook', key: 'engineering/common', title: 'B' })
    ).toThrow()
  })

  it('enforces unique active contract_key but allows multiple inactive rows with same key', () => {
    const def = makeDefinition({ definition_type: 'parser_contract', key: `pc-${randomUUID()}` })
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'TASK_COMPLETE', active: 1,
    })
    expect(() =>
      contracts.create({
        id: randomUUID(), definition_id: def.id, contract_key: 'TASK_COMPLETE', active: 1,
      })
    ).toThrow()
    // Inactive duplicates are allowed
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'TASK_COMPLETE', active: 0,
    })
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'TASK_COMPLETE', active: 0,
    })
    expect(contracts.listAll().length).toBe(3)
  })
})

// ─── osDefinitionRepo ───────────────────────────────────────────────────────

describe('osDefinitionRepo', () => {
  it('creates and retrieves a definition by id and key', () => {
    const def = makeDefinition({ key: 'engineering/feature' })
    expect(def.title).toBe('Engineering Common')
    const byKey = defs.findByKey('engineering/feature')
    expect(byKey?.id).toBe(def.id)
  })

  it('lists with filters: type, owner_domain, status, search', () => {
    makeDefinition({ key: 'engineering/common', definition_type: 'playbook', owner_domain: 'engineering', status: 'published' })
    makeDefinition({ key: 'product/spec',        definition_type: 'playbook', owner_domain: 'product',     status: 'draft' })
    makeDefinition({ key: 'task-runner/nudge',   definition_type: 'prompt',   owner_domain: 'engineering', status: 'published' })

    expect(defs.listAll({ definition_type: 'playbook' }).length).toBe(2)
    expect(defs.listAll({ owner_domain: 'engineering' }).length).toBe(2)
    expect(defs.listAll({ status: 'draft' }).length).toBe(1)
    expect(defs.listAll({ search: 'nudge' }).length).toBe(1)
    expect(defs.listAll({ search: 'engineering/' }).length).toBe(1)
  })

  it('updateFields refreshes updated_at automatically', async () => {
    const def = makeDefinition()
    await new Promise(r => setTimeout(r, 1100))
    defs.updateFields(def.id, { title: 'Updated Title' })
    const after = defs.findById(def.id)
    expect(after.title).toBe('Updated Title')
    expect(after.updated_at).not.toBe(def.updated_at)
  })

  it('countByType groups counts by definition_type', () => {
    makeDefinition({ key: 'k1', definition_type: 'playbook' })
    makeDefinition({ key: 'k2', definition_type: 'playbook' })
    makeDefinition({ key: 'k3', definition_type: 'prompt' })
    const counts = defs.countByType()
    const map = Object.fromEntries(counts.map((r: any) => [r.definition_type, r.count]))
    expect(map.playbook).toBe(2)
    expect(map.prompt).toBe(1)
  })

  // ── append-only versioning ───────────────────────────────────────────────

  it('creates versions with monotonically increasing version numbers', () => {
    const def = makeDefinition()
    const v1 = randomUUID()
    defs.createVersion({
      id: v1, definition_id: def.id,
      version_number: defs.nextVersionNumber(def.id),
      content_format: 'markdown', content_body: '# v1',
    })
    expect(defs.nextVersionNumber(def.id)).toBe(2)
    const v2 = randomUUID()
    defs.createVersion({
      id: v2, definition_id: def.id,
      version_number: defs.nextVersionNumber(def.id),
      content_format: 'markdown', content_body: '# v2',
    })
    const all = defs.findVersionsByDefinition(def.id)
    expect(all.map((v: any) => v.version_number)).toEqual([2, 1])
    expect(defs.findLatestVersion(def.id).id).toBe(v2)
  })

  it('rejects duplicate (definition_id, version_number) — append-only invariant', () => {
    const def = makeDefinition()
    defs.createVersion({
      id: randomUUID(), definition_id: def.id, version_number: 1,
      content_format: 'markdown', content_body: 'x',
    })
    expect(() =>
      defs.createVersion({
        id: randomUUID(), definition_id: def.id, version_number: 1,
        content_format: 'markdown', content_body: 'y',
      })
    ).toThrow()
  })

  it('cascades version delete when definition is deleted', () => {
    const def = makeDefinition()
    defs.createVersion({
      id: randomUUID(), definition_id: def.id, version_number: 1,
      content_format: 'markdown', content_body: 'x',
    })
    defs.deleteById(def.id)
    expect(defs.findVersionsByDefinition(def.id).length).toBe(0)
  })

  it('setCurrentVersion points definition at a version', () => {
    const def = makeDefinition()
    const versionId = randomUUID()
    defs.createVersion({
      id: versionId, definition_id: def.id, version_number: 1,
      content_format: 'markdown', content_body: '# c',
    })
    defs.setCurrentVersion(def.id, versionId)
    expect(defs.findById(def.id).current_version_id).toBe(versionId)
  })
})

// ─── osBindingRepo ──────────────────────────────────────────────────────────

describe('osBindingRepo', () => {
  it('creates a binding with nullable scope dimensions', () => {
    const def = makeDefinition()
    const id = randomUUID()
    bindings.create({
      id, definition_id: def.id,
      binding_type: 'task_execution',
      department_id: 'engineering',
      // stage / task_type / runtime_type / engine_type / project_id all NULL
    })
    const row = bindings.findById(id)
    expect(row.department_id).toBe('engineering')
    expect(row.stage).toBeNull()
    expect(row.runtime_type).toBeNull()
    expect(row.active).toBe(1)
  })

  it('lists by filters and returns ordered by priority desc', () => {
    const def = makeDefinition()
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', priority: 1,
    })
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build', priority: 5,
    })
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'project_chat',
      project_id: 'proj-1', priority: 10,
    })

    const eng = bindings.listAll({ department_id: 'engineering' })
    expect(eng.length).toBe(2)
    expect(eng[0].priority).toBe(5)

    const chat = bindings.listAll({ binding_type: 'project_chat' })
    expect(chat.length).toBe(1)
    expect(chat[0].project_id).toBe('proj-1')

    const byDef = bindings.findByDefinitionId(def.id)
    expect(byDef.length).toBe(3)
    expect(byDef[0].priority).toBe(10)
  })

  it('countByDefinitionId returns binding count', () => {
    const def = makeDefinition()
    expect(bindings.countByDefinitionId(def.id)).toBe(0)
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'task_execution',
    })
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'project_chat',
    })
    expect(bindings.countByDefinitionId(def.id)).toBe(2)
  })

  it('updateFields and deleteById work', () => {
    const def = makeDefinition()
    const id = randomUUID()
    bindings.create({
      id, definition_id: def.id, binding_type: 'task_execution', priority: 0,
    })
    bindings.updateFields(id, { priority: 99, active: 0 })
    const updated = bindings.findById(id)
    expect(updated.priority).toBe(99)
    expect(updated.active).toBe(0)

    bindings.deleteById(id)
    expect(bindings.findById(id)).toBeUndefined()
  })

  it('cascade deletes bindings when definition deleted', () => {
    const def = makeDefinition()
    bindings.create({
      id: randomUUID(), definition_id: def.id, binding_type: 'task_execution',
    })
    defs.deleteById(def.id)
    expect(bindings.findByDefinitionId(def.id).length).toBe(0)
  })
})

// ─── osContractRepo ─────────────────────────────────────────────────────────

describe('osContractRepo', () => {
  it('creates a parser contract and finds it by active key', () => {
    const def = makeDefinition({ definition_type: 'parser_contract' })
    const id = randomUUID()
    contracts.create({
      id, definition_id: def.id,
      contract_key: 'TASK_PLAN',
      marker_format: '<!--TASK_PLAN ... TASK_PLAN-->',
      pattern: '<!--TASK_PLAN([\\s\\S]*?)TASK_PLAN-->',
      schema_json: JSON.stringify({ tasks: 'array' }),
      failure_protocol_json: null,
      side_effects_json: JSON.stringify({ creates: 'tasks' }),
      active: 1,
    })
    const found = contracts.findActiveByKey('TASK_PLAN')
    expect(found.id).toBe(id)
    expect(found.marker_format).toContain('TASK_PLAN')
  })

  it('listAll filters by active flag', () => {
    const def = makeDefinition({ definition_type: 'parser_contract' })
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'A', active: 1,
    })
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'B', active: 0,
    })
    expect(contracts.listAll({ active: true }).length).toBe(1)
    expect(contracts.listAll({ active: false }).length).toBe(1)
    expect(contracts.listAll().length).toBe(2)
  })

  it('deactivate flips active to 0', () => {
    const def = makeDefinition({ definition_type: 'parser_contract' })
    const id = randomUUID()
    contracts.create({
      id, definition_id: def.id, contract_key: 'BUG_FIXES', active: 1,
    })
    contracts.deactivate(id)
    expect(contracts.findById(id).active).toBe(0)
    expect(contracts.findActiveByKey('BUG_FIXES')).toBeUndefined()
  })

  it('cascade deletes contracts when definition deleted', () => {
    const def = makeDefinition({ definition_type: 'parser_contract' })
    contracts.create({
      id: randomUUID(), definition_id: def.id, contract_key: 'PROJECT_META', active: 1,
    })
    defs.deleteById(def.id)
    expect(contracts.findByDefinitionId(def.id).length).toBe(0)
  })
})
