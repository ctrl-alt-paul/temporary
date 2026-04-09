/**
 * Tests for osWhereUsedFormatter — pure-function tests, no DB.
 * Phase 4 hardening Piece A3.
 */
import { describe, it, expect } from 'vitest'
import {
  formatBinding,
  formatWhereUsed,
} from '../server/services/osWhereUsedFormatter.js'

function makeBinding(overrides: Record<string, any> = {}) {
  return {
    id: 'b-1',
    definition_id: 'def-1',
    binding_type: 'task_execution',
    department_id: null,
    stage: null,
    task_type: null,
    runtime_type: null,
    engine_type: null,
    project_id: null,
    priority: 0,
    active: 1,
    ...overrides,
  }
}

describe('formatBinding — single sentences', () => {
  it('global default (no scope)', () => {
    const r = formatBinding(makeBinding())
    expect(r.is_global).toBe(true)
    expect(r.sentence).toContain('Always applied')
    expect(r.sentence).toContain('tasks')
  })

  it('department only → "Used by all {department} tasks"', () => {
    const r = formatBinding(makeBinding({ department_id: 'engineering' }))
    expect(r.sentence).toBe('Used by all engineering tasks')
    expect(r.is_global).toBe(false)
  })

  it('department + task_type', () => {
    const r = formatBinding(makeBinding({ department_id: 'engineering', task_type: 'feature' }))
    expect(r.sentence).toBe('Used when a engineering task of type feature runs')
  })

  it('task_type only', () => {
    const r = formatBinding(makeBinding({ task_type: 'feature' }))
    expect(r.sentence).toBe('Used for feature tasks')
  })

  it('department + stage', () => {
    const r = formatBinding(makeBinding({ department_id: 'engineering', stage: 'build' }))
    expect(r.sentence).toBe('Used in the build stage for engineering')
  })

  it('stage only', () => {
    const r = formatBinding(makeBinding({ stage: 'build' }))
    expect(r.sentence).toBe('Used in the build stage')
  })

  it('department + runtime_type', () => {
    const r = formatBinding(makeBinding({ department_id: 'engineering', runtime_type: 'static' }))
    expect(r.sentence).toBe('Used for engineering tasks on static runtimes')
  })

  it('runtime_type only', () => {
    const r = formatBinding(makeBinding({ runtime_type: 'static' }))
    expect(r.sentence).toBe('Used on static runtimes')
  })

  it('project_id pinning', () => {
    const r = formatBinding(makeBinding({ project_id: 'proj-1', department_id: 'engineering' }))
    expect(r.sentence).toContain('Pinned to project proj-1')
    expect(r.sentence).toContain('engineering')
  })

  it('engine_type clause appended', () => {
    const r = formatBinding(makeBinding({
      department_id: 'engineering',
      stage: 'build',
      engine_type: 'claude-cli',
    }))
    expect(r.sentence).toContain('build stage for engineering')
    expect(r.sentence).toContain('when the engine is claude-cli')
  })

  it('inactive bindings get an [inactive] prefix', () => {
    const r = formatBinding(makeBinding({ department_id: 'engineering', active: 0 }))
    expect(r.sentence.startsWith('[inactive]')).toBe(true)
    expect(r.active).toBe(false)
  })

  it('returns the structured dimensions for the "Show details" reveal', () => {
    const r = formatBinding(makeBinding({
      department_id: 'engineering',
      stage: 'build',
      task_type: 'feature',
    }))
    expect(r.dimensions).toEqual([
      { key: 'department_id', value: 'engineering' },
      { key: 'stage', value: 'build' },
      { key: 'task_type', value: 'feature' },
    ])
  })

  it('phrases project_chat bindings with "project chat sessions" noun', () => {
    const r = formatBinding(makeBinding({
      binding_type: 'project_chat',
      department_id: 'product',
    }))
    expect(r.sentence).toContain('project chat sessions')
  })

  it('phrases gate bindings with "gate checks" noun', () => {
    const r = formatBinding(makeBinding({ binding_type: 'gate', department_id: 'qa' }))
    expect(r.sentence).toContain('gate checks')
  })

  it('throws on null input', () => {
    expect(() => formatBinding(null as any)).toThrow(/binding object/)
  })
})

describe('formatWhereUsed — list ordering', () => {
  it('returns [] for non-array input', () => {
    expect(formatWhereUsed(null as any)).toEqual([])
    expect(formatWhereUsed(undefined as any)).toEqual([])
  })

  it('orders active bindings before inactive', () => {
    const out = formatWhereUsed([
      makeBinding({ id: 'inactive-high', priority: 99, active: 0, department_id: 'engineering' }),
      makeBinding({ id: 'active-low',    priority: 1,  active: 1, department_id: 'product' }),
    ])
    expect(out[0].binding_id).toBe('active-low')
    expect(out[1].binding_id).toBe('inactive-high')
  })

  it('orders by priority desc within the active group', () => {
    const out = formatWhereUsed([
      makeBinding({ id: 'low',  priority: 1,  department_id: 'engineering' }),
      makeBinding({ id: 'high', priority: 10, department_id: 'product' }),
      makeBinding({ id: 'mid',  priority: 5,  department_id: 'qa' }),
    ])
    expect(out.map((x) => x.binding_id)).toEqual(['high', 'mid', 'low'])
  })
})
