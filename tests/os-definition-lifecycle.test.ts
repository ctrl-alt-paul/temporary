/**
 * OS definition + version lifecycle tests — Phase 2 Task 01.
 * Covers state machine: create → draft → publish → archive, plus the
 * immutability and single-draft invariants.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let defSvc: typeof import('../server/services/osDefinitionService.js')
let verSvc: typeof import('../server/services/osVersionService.js')
let defRepo: typeof import('../server/repos/osDefinitionRepo.js')
let db: any

beforeAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-lifecycle-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  defSvc = await import('../server/services/osDefinitionService.js')
  verSvc = await import('../server/services/osVersionService.js')
  defRepo = await import('../server/repos/osDefinitionRepo.js')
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

function freshDefinition(overrides: Record<string, any> = {}) {
  return defSvc.createDefinition({
    definition_type: 'playbook',
    key: `test/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Test Definition',
    owner_domain: 'engineering',
    ...overrides,
  })
}

// ─── createDefinition ───────────────────────────────────────────────────────

describe('osDefinitionService.createDefinition', () => {
  it('creates a definition shell in draft status with no versions', () => {
    const def = freshDefinition()
    expect(def.status).toBe('draft')
    expect(def.current_version_id).toBeNull()
    expect(verSvc.listVersions(def.id).length).toBe(0)
  })

  it('rejects duplicate keys with ConflictError', () => {
    freshDefinition({ key: 'dup/key' })
    expect(() => freshDefinition({ key: 'dup/key' })).toThrow(/already exists/)
  })

  it('rejects invalid definition_type', () => {
    expect(() => defSvc.createDefinition({
      definition_type: 'bogus' as any, key: 'k', title: 't',
    })).toThrow(/definition_type/)
  })

  it('rejects missing key/title', () => {
    expect(() => defSvc.createDefinition({
      definition_type: 'playbook', key: '', title: 't',
    } as any)).toThrow(/key is required/)
    expect(() => defSvc.createDefinition({
      definition_type: 'playbook', key: 'k', title: '',
    } as any)).toThrow(/title is required/)
  })

  it('supports all four definition types', () => {
    for (const t of ['playbook', 'prompt', 'validation', 'parser_contract']) {
      const d = defSvc.createDefinition({
        definition_type: t as any, key: `t/${t}`, title: t,
      })
      expect(d.definition_type).toBe(t)
    }
  })
})

// ─── createDraft ────────────────────────────────────────────────────────────

describe('osVersionService.createDraft', () => {
  it('creates the first draft with provided content', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, {
      content_body: '# hello',
      content_format: 'markdown',
      change_summary: 'first draft',
      created_by: 'tester',
    })
    expect(v.version_number).toBe(1)
    expect(v.published_at).toBeNull()
    expect(v.content_body).toBe('# hello')
    expect(v.created_by).toBe('tester')
  })

  it('copies published content as starting point on subsequent drafts', () => {
    const def = freshDefinition()
    const v1 = verSvc.createDraft(def.id, { content_body: '# v1', content_format: 'markdown' })
    verSvc.publishDraft(v1.id)
    const v2 = verSvc.createDraft(def.id) // no content provided
    expect(v2.version_number).toBe(2)
    expect(v2.content_body).toBe('# v1') // copied from published
    expect(v2.content_format).toBe('markdown')
    expect(v2.published_at).toBeNull()
  })

  it('rejects creating a second concurrent draft', () => {
    const def = freshDefinition()
    verSvc.createDraft(def.id, { content_body: 'a' })
    expect(() => verSvc.createDraft(def.id, { content_body: 'b' }))
      .toThrow(/already has an active draft/)
  })

  it('rejects creating a draft on an archived definition', () => {
    const def = freshDefinition()
    defSvc.archiveDefinition(def.id)
    expect(() => verSvc.createDraft(def.id, { content_body: 'x' }))
      .toThrow(/archived/)
  })

  it('rejects invalid content_format', () => {
    const def = freshDefinition()
    expect(() => verSvc.createDraft(def.id, {
      content_body: 'x', content_format: 'pdf' as any,
    })).toThrow(/content_format/)
  })

  it('stores metadata as JSON', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, {
      content_body: 'x',
      metadata: { source: 'test', tags: ['a', 'b'] },
    })
    expect(JSON.parse(v.metadata_json)).toEqual({ source: 'test', tags: ['a', 'b'] })
  })
})

// ─── updateDraft ────────────────────────────────────────────────────────────

describe('osVersionService.updateDraft', () => {
  it('edits content_body, metadata, and change_summary on a draft', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'a' })
    const updated = verSvc.updateDraft(v.id, {
      content_body: 'b',
      metadata: { x: 1 },
      change_summary: 'edited',
    })
    expect(updated.content_body).toBe('b')
    expect(JSON.parse(updated.metadata_json)).toEqual({ x: 1 })
    expect(updated.change_summary).toBe('edited')
  })

  it('clears metadata when null is passed', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'a', metadata: { x: 1 } })
    const updated = verSvc.updateDraft(v.id, { metadata: null })
    expect(updated.metadata_json).toBeNull()
  })

  it('rejects edits to a published version (immutability)', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'a' })
    verSvc.publishDraft(v.id)
    expect(() => verSvc.updateDraft(v.id, { content_body: 'b' }))
      .toThrow(/published and cannot be edited/)
  })

  it('rejects invalid content_format on update', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'a' })
    expect(() => verSvc.updateDraft(v.id, { content_format: 'binary' as any }))
      .toThrow(/content_format/)
  })

  it('returns the version unchanged when no writable fields provided', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'a' })
    const result = verSvc.updateDraft(v.id, {})
    expect(result.id).toBe(v.id)
    expect(result.content_body).toBe('a')
  })
})

// ─── publishDraft ───────────────────────────────────────────────────────────

describe('osVersionService.publishDraft', () => {
  it('sets published_at, updates current_version_id, transitions def to published', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'x' })
    const published = verSvc.publishDraft(v.id)
    expect(published.published_at).not.toBeNull()

    const refreshed = defRepo.findById(def.id)
    expect(refreshed.status).toBe('published')
    expect(refreshed.current_version_id).toBe(v.id)
  })

  it('rejects publishing an already-published version', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'x' })
    verSvc.publishDraft(v.id)
    expect(() => verSvc.publishDraft(v.id)).toThrow(/already published/)
  })

  it('rejects publishing a draft on an archived definition', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'x' })
    defSvc.archiveDefinition(def.id)
    expect(() => verSvc.publishDraft(v.id)).toThrow(/archived/)
  })

  it('publishing v2 leaves v1 immutable and updates current_version_id to v2', () => {
    const def = freshDefinition()
    const v1 = verSvc.createDraft(def.id, { content_body: '# v1' })
    verSvc.publishDraft(v1.id)
    const v2 = verSvc.createDraft(def.id, { content_body: '# v2' })
    verSvc.publishDraft(v2.id)

    expect(defRepo.findById(def.id).current_version_id).toBe(v2.id)
    expect(verSvc.getVersion(v1.id).content_body).toBe('# v1')
    expect(() => verSvc.updateDraft(v1.id, { content_body: 'tamper' }))
      .toThrow(/published/)
  })
})

// ─── archiveDefinition ──────────────────────────────────────────────────────

describe('osDefinitionService.archiveDefinition', () => {
  it('sets status to archived and preserves all version history', () => {
    const def = freshDefinition()
    const v1 = verSvc.createDraft(def.id, { content_body: 'a' })
    verSvc.publishDraft(v1.id)
    const v2 = verSvc.createDraft(def.id, { content_body: 'b' })

    defSvc.archiveDefinition(def.id)
    const archived = defRepo.findById(def.id)
    expect(archived.status).toBe('archived')

    const versions = verSvc.listVersions(def.id)
    expect(versions.length).toBe(2)
    expect(versions.map((v: any) => v.id).sort()).toEqual([v1.id, v2.id].sort())
  })

  it('is idempotent — re-archiving is a no-op', () => {
    const def = freshDefinition()
    defSvc.archiveDefinition(def.id)
    expect(() => defSvc.archiveDefinition(def.id)).not.toThrow()
    expect(defRepo.findById(def.id).status).toBe('archived')
  })

  it('throws NotFoundError for unknown id', () => {
    expect(() => defSvc.archiveDefinition('does-not-exist')).toThrow(/not found/)
  })
})

// ─── findDraft ──────────────────────────────────────────────────────────────

describe('osVersionService.findDraft', () => {
  it('returns null when no draft exists', () => {
    const def = freshDefinition()
    expect(verSvc.findDraft(def.id)).toBeNull()
  })

  it('returns the active draft when one exists', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'x' })
    expect(verSvc.findDraft(def.id)?.id).toBe(v.id)
  })

  it('returns null after the draft is published', () => {
    const def = freshDefinition()
    const v = verSvc.createDraft(def.id, { content_body: 'x' })
    verSvc.publishDraft(v.id)
    expect(verSvc.findDraft(def.id)).toBeNull()
  })
})
