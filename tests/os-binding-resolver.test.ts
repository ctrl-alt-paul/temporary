/**
 * OS binding service + resolver tests — Phase 2 Task 02.
 * Covers binding CRUD, scope-matching repo query, deterministic precedence
 * resolution, ambiguity detection, and active-flag filtering.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let bindingSvc: typeof import('../server/services/osBindingService.js')
let resolver: typeof import('../server/services/osBindingResolver.js')
let defSvc: typeof import('../server/services/osDefinitionService.js')
let bindingRepo: typeof import('../server/repos/osBindingRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-binding-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  bindingSvc = await import('../server/services/osBindingService.js')
  resolver = await import('../server/services/osBindingResolver.js')
  defSvc = await import('../server/services/osDefinitionService.js')
  bindingRepo = await import('../server/repos/osBindingRepo.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
})

beforeEach(() => {
  db.exec('DELETE FROM os_bindings')
  db.exec('DELETE FROM os_definition_versions')
  db.exec('DELETE FROM os_definitions')
})

let counter = 0
function makeDef(typeOverride: string = 'playbook') {
  counter += 1
  return defSvc.createDefinition({
    definition_type: typeOverride as any,
    key: `t/${typeOverride}/${counter}`,
    title: `Test ${counter}`,
    owner_domain: 'engineering',
  })
}

// ─── osBindingService CRUD ──────────────────────────────────────────────────

describe('osBindingService CRUD', () => {
  it('creates a binding with a definition reference', () => {
    const def = makeDef()
    const b = bindingSvc.createBinding({
      definition_id: def.id,
      binding_type: 'task_execution',
      department_id: 'engineering',
      priority: 5,
    })
    expect(b.id).toBeTruthy()
    expect(b.department_id).toBe('engineering')
    expect(b.active).toBe(1)
    expect(b.priority).toBe(5)
  })

  it('rejects unknown definition_id', () => {
    expect(() => bindingSvc.createBinding({
      definition_id: 'nope', binding_type: 'task_execution',
    })).toThrow(/not found/)
  })

  it('rejects invalid binding_type', () => {
    const def = makeDef()
    expect(() => bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'made_up' as any,
    })).toThrow(/binding_type/)
  })

  it('updates scope dimensions, priority, and active flag', () => {
    const def = makeDef()
    const b = bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution', department_id: 'engineering',
    })
    const updated = bindingSvc.updateBinding(b.id, {
      stage: 'build', priority: 99, active: false,
    })
    expect(updated.stage).toBe('build')
    expect(updated.priority).toBe(99)
    expect(updated.active).toBe(0)
  })

  it('clears a scope dimension when set to null', () => {
    const def = makeDef()
    const b = bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build',
    })
    const updated = bindingSvc.updateBinding(b.id, { stage: null })
    expect(updated.stage).toBeNull()
  })

  it('deletes a binding', () => {
    const def = makeDef()
    const b = bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution',
    })
    bindingSvc.deleteBinding(b.id)
    expect(bindingRepo.findById(b.id)).toBeUndefined()
  })

  it('listBindingsForDefinition 404s for unknown definition', () => {
    expect(() => bindingSvc.listBindingsForDefinition('nope')).toThrow(/not found/)
  })
})

// ─── findMatchingScope (repo) ───────────────────────────────────────────────

describe('osBindingRepo.findMatchingScope', () => {
  it('matches wildcard bindings against a more specific query', () => {
    const def = makeDef()
    bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', // stage/task_type wildcard
    })
    const matches = bindingRepo.findMatchingScope({
      binding_type: 'task_execution',
      department_id: 'engineering',
      stage: 'build',
      task_type: 'feature',
    })
    expect(matches.length).toBe(1)
  })

  it('rejects bindings whose specific dimension does not match the query', () => {
    const def = makeDef()
    bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build',
    })
    const matches = bindingRepo.findMatchingScope({
      binding_type: 'task_execution',
      department_id: 'engineering',
      stage: 'test', // wrong stage
    })
    expect(matches.length).toBe(0)
  })

  it('a less-specific query cannot match a more-specific binding', () => {
    const def = makeDef()
    bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build',
    })
    const matches = bindingRepo.findMatchingScope({
      binding_type: 'task_execution',
      department_id: 'engineering',
      // stage omitted → must match binding.stage IS NULL only
    })
    expect(matches.length).toBe(0)
  })

  it('ignores inactive bindings', () => {
    const def = makeDef()
    const b = bindingSvc.createBinding({
      definition_id: def.id, binding_type: 'task_execution', department_id: 'engineering',
    })
    bindingSvc.updateBinding(b.id, { active: false })
    const matches = bindingRepo.findMatchingScope({
      binding_type: 'task_execution', department_id: 'engineering',
    })
    expect(matches.length).toBe(0)
  })
})

// ─── resolver precedence ────────────────────────────────────────────────────

describe('osBindingResolver precedence', () => {
  it('task_type binding beats department-only binding', () => {
    const deptOnly = makeDef()
    const taskTyped = makeDef()
    bindingSvc.createBinding({
      definition_id: deptOnly.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: taskTyped.id, binding_type: 'task_execution',
      department_id: 'engineering', task_type: 'feature',
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
      task_type: 'feature',
    })
    expect(winner.definition_id).toBe(taskTyped.id)
  })

  it('project-specific binding beats general binding', () => {
    const general = makeDef()
    const projectSpecific = makeDef()
    bindingSvc.createBinding({
      definition_id: general.id, binding_type: 'task_execution',
      department_id: 'engineering', task_type: 'feature',
    })
    bindingSvc.createBinding({
      definition_id: projectSpecific.id, binding_type: 'task_execution',
      department_id: 'engineering', task_type: 'feature', project_id: 'proj-1',
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
      task_type: 'feature',
      project_id: 'proj-1',
    })
    expect(winner.definition_id).toBe(projectSpecific.id)
  })

  it('engine-specific binding beats engine-agnostic binding', () => {
    const agnostic = makeDef()
    const engineSpecific = makeDef()
    bindingSvc.createBinding({
      definition_id: agnostic.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: engineSpecific.id, binding_type: 'task_execution',
      department_id: 'engineering', engine_type: 'claude-cli',
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
      engine_type: 'claude-cli',
    })
    expect(winner.definition_id).toBe(engineSpecific.id)
  })

  it('stage-level binding beats department-level binding', () => {
    const deptOnly = makeDef()
    const stageScoped = makeDef()
    bindingSvc.createBinding({
      definition_id: deptOnly.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: stageScoped.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build',
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
      stage: 'build',
    })
    expect(winner.definition_id).toBe(stageScoped.id)
  })

  it('runtime-specific binding beats runtime-agnostic binding', () => {
    const agnostic = makeDef()
    const runtimeScoped = makeDef()
    bindingSvc.createBinding({
      definition_id: agnostic.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: runtimeScoped.id, binding_type: 'task_execution',
      department_id: 'engineering', runtime_type: 'static',
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
      runtime_type: 'static',
    })
    expect(winner.definition_id).toBe(runtimeScoped.id)
  })
})

// ─── resolveAll ─────────────────────────────────────────────────────────────

describe('osBindingResolver.resolveAll', () => {
  it('returns all matching bindings ordered by specificity desc', () => {
    const common = makeDef()
    const stageScoped = makeDef()
    const taskScoped = makeDef()
    bindingSvc.createBinding({
      definition_id: common.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: stageScoped.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build',
    })
    bindingSvc.createBinding({
      definition_id: taskScoped.id, binding_type: 'task_execution',
      department_id: 'engineering', stage: 'build', task_type: 'feature',
    })

    const all = resolver.resolveAll({
      binding_type: 'task_execution',
      department_id: 'engineering',
      stage: 'build',
      task_type: 'feature',
    })
    expect(all.length).toBe(3)
    expect(all.map((r: any) => r.definition_id)).toEqual([
      taskScoped.id, stageScoped.id, common.id,
    ])
    expect(all[0]._score).toBeGreaterThan(all[1]._score)
    expect(all[1]._score).toBeGreaterThan(all[2]._score)
  })

  it('returns empty array when nothing matches', () => {
    const all = resolver.resolveAll({
      binding_type: 'task_execution',
      department_id: 'engineering',
    })
    expect(all).toEqual([])
  })
})

// ─── ambiguity detection ────────────────────────────────────────────────────

describe('osBindingResolver ambiguity', () => {
  it('throws ConflictError when two bindings tie at the top score', () => {
    const a = makeDef()
    const b = makeDef()
    // Two bindings with identical specificity and identical priority — tied.
    bindingSvc.createBinding({
      definition_id: a.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: b.id, binding_type: 'task_execution',
      department_id: 'engineering',
    })
    expect(() => resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
    })).toThrow(/ambiguous/)
  })

  it('priority field breaks specificity ties without ambiguity', () => {
    const a = makeDef()
    const b = makeDef()
    bindingSvc.createBinding({
      definition_id: a.id, binding_type: 'task_execution',
      department_id: 'engineering', priority: 1,
    })
    bindingSvc.createBinding({
      definition_id: b.id, binding_type: 'task_execution',
      department_id: 'engineering', priority: 9,
    })
    const winner = resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
    })
    expect(winner.definition_id).toBe(b.id)
  })

  it('returns null when no bindings match', () => {
    expect(resolver.resolve({
      binding_type: 'task_execution',
      department_id: 'engineering',
    })).toBeNull()
  })

  it('rejects queries missing binding_type', () => {
    expect(() => resolver.resolve({} as any)).toThrow(/binding_type/)
  })

  it('rejects queries with unknown binding_type', () => {
    expect(() => resolver.resolve({ binding_type: 'made_up' as any }))
      .toThrow(/binding_type/)
  })
})

// ─── binding_type isolation ─────────────────────────────────────────────────

describe('osBindingResolver binding_type isolation', () => {
  it('bindings of one type do not match a query for another type', () => {
    const taskDef = makeDef()
    const chatDef = makeDef()
    bindingSvc.createBinding({
      definition_id: taskDef.id, binding_type: 'task_execution', department_id: 'engineering',
    })
    bindingSvc.createBinding({
      definition_id: chatDef.id, binding_type: 'project_chat', department_id: 'engineering',
    })

    const winner = resolver.resolve({
      binding_type: 'project_chat',
      department_id: 'engineering',
    })
    expect(winner.definition_id).toBe(chatDef.id)
  })
})
