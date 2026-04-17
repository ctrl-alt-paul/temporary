/**
 * Phase E §10-A — proposal service extensions + 4 new tools tests.
 * Covers: VALID_TYPES / VALID_SOURCES enforcement, mergeProposalsMany,
 * splitProposal, attachEvidence, and each Dex tool's validateInput +
 * dispatch path.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let proposalService: any
let toolRegistry: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-proposal10-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  proposalService = await import('../server/services/proposalService.js')
  toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM proposals').run()
}

const tool = (name: string) => toolRegistry.findTool(name)

beforeEach(() => resetWorld())

// ─── VALID_TYPES / VALID_SOURCES ──────────────────────────────────────────

describe('createProposal — enums', () => {
  it('accepts a Phase E type like project_enhancement', () => {
    const p = proposalService.createProposal({
      title: 'T', summary: 'S', type: 'project_enhancement', source: 'dex_project_review',
    })
    expect(p.type).toBe('project_enhancement')
    expect(p.source).toBe('dex_project_review')
  })

  it('rejects unknown type', () => {
    expect(() => proposalService.createProposal({
      title: 'T', summary: 'S', type: 'bogus', source: 'open_scan',
    })).toThrow(/type must be one of/)
  })

  it('rejects unknown source', () => {
    expect(() => proposalService.createProposal({
      title: 'T', summary: 'S', type: 'feature', source: 'rogue_source',
    })).toThrow(/source must be one of/)
  })
})

// ─── mergeProposalsMany ───────────────────────────────────────────────────

describe('mergeProposalsMany', () => {
  it('flips each merge_id to status=merged + accumulates evidence', () => {
    const primary = proposalService.createProposal({
      title: 'Primary', summary: 'P', type: 'feature', source: 'open_scan',
      evidence_json: [{ kind: 'url', value: 'https://a' }],
    })
    const a = proposalService.createProposal({
      title: 'A', summary: 'A', type: 'feature', source: 'open_scan',
      evidence_json: [{ kind: 'url', value: 'https://b' }],
    })
    const b = proposalService.createProposal({
      title: 'B', summary: 'B', type: 'feature', source: 'open_scan',
      evidence_json: [{ kind: 'url', value: 'https://c' }],
    })
    const result = proposalService.mergeProposalsMany(primary.id, [a.id, b.id], 'dup')
    expect(result.id).toBe(primary.id)
    const evidence = JSON.parse(result.evidence_json || '[]')
    expect(evidence.length).toBe(3)
    const afterA = proposalService.getProposal(a.id)
    const afterB = proposalService.getProposal(b.id)
    expect(afterA.status).toBe('merged')
    expect(afterB.status).toBe('merged')
    expect(afterA.merged_into_id).toBe(primary.id)
  })

  it('stamps rationale into primary.ceo_notes', () => {
    const primary = proposalService.createProposal({ title: 'P', summary: 'P', type: 'feature', source: 'open_scan' })
    const a = proposalService.createProposal({ title: 'A', summary: 'A', type: 'feature', source: 'open_scan' })
    proposalService.mergeProposalsMany(primary.id, [a.id], 'CEO said they are the same')
    const after = proposalService.getProposal(primary.id)
    expect(after.ceo_notes).toContain('CEO said they are the same')
  })

  it('throws on empty merge_ids', () => {
    const primary = proposalService.createProposal({ title: 'P', summary: 'P', type: 'feature', source: 'open_scan' })
    expect(() => proposalService.mergeProposalsMany(primary.id, [])).toThrow(/non-empty/)
  })
})

// ─── splitProposal ────────────────────────────────────────────────────────

describe('splitProposal', () => {
  it('creates derivatives with merged_from_ids pointing to source', () => {
    const source = proposalService.createProposal({
      title: 'Big idea', summary: 'one big thing', type: 'feature', source: 'open_scan',
    })
    const result = proposalService.splitProposal(source.id, [
      { title: 'Part A', summary: 'a', type: 'feature' },
      { title: 'Part B', summary: 'b', type: 'improvement' },
    ], 'split per CEO')
    expect(result.derivatives).toHaveLength(2)
    for (const d of result.derivatives) {
      expect(d.merged_from_ids).toBe(source.id)
    }
    expect(result.source.status).toBe('split')
    expect(result.source.ceo_notes).toContain('split per CEO')
  })

  it('throws on empty derivatives', () => {
    const source = proposalService.createProposal({ title: 'x', summary: 'x', type: 'feature', source: 'open_scan' })
    expect(() => proposalService.splitProposal(source.id, [])).toThrow(/non-empty/)
  })
})

// ─── attachEvidence ───────────────────────────────────────────────────────

describe('attachEvidence', () => {
  it('appends to evidence_json array', () => {
    const p = proposalService.createProposal({
      title: 'E', summary: 'e', type: 'feature', source: 'open_scan',
      evidence_json: [{ kind: 'url', value: 'https://one' }],
    })
    const updated = proposalService.attachEvidence(p.id, { kind: 'note', value: 'reviewed by CEO' })
    const evidence = JSON.parse(updated.evidence_json)
    expect(evidence).toHaveLength(2)
    expect(evidence[1].kind).toBe('note')
    expect(evidence[1].value).toBe('reviewed by CEO')
    expect(evidence[1].attached_at).toBeTruthy()
  })

  it('rejects invalid kind', () => {
    const p = proposalService.createProposal({ title: 'x', summary: 'x', type: 'feature', source: 'open_scan' })
    expect(() => proposalService.attachEvidence(p.id, { kind: 'bogus', value: 'x' })).toThrow(/kind must be one of/)
  })

  it('requires kind + value', () => {
    const p = proposalService.createProposal({ title: 'x', summary: 'x', type: 'feature', source: 'open_scan' })
    expect(() => proposalService.attachEvidence(p.id, { kind: 'note' } as any)).toThrow()
    expect(() => proposalService.attachEvidence(p.id, {} as any)).toThrow()
  })
})

// ─── Dex tools ────────────────────────────────────────────────────────────

describe('Phase E §10 Dex tools — registry', () => {
  it('4 new tools exist', () => {
    for (const name of ['validate_proposal', 'merge_proposals', 'split_proposal', 'attach_evidence']) {
      expect(tool(name), `missing ${name}`).toBeDefined()
      expect(tool(name).capability_group).toBe('proposal')
    }
  })
})

describe('validate_proposal tool', () => {
  it('validates input shape', () => {
    const t = tool('validate_proposal')
    expect(t.validateInput({}).ok).toBe(false)
    expect(t.validateInput({ id: 'x', depth: 'wrong' }).ok).toBe(false)
    expect(t.validateInput({ id: 'x' }).ok).toBe(true)
    expect(t.validateInput({ id: 'x', depth: 'deep' }).ok).toBe(true)
  })
})

describe('merge_proposals tool', () => {
  it('validates input shape', () => {
    const t = tool('merge_proposals')
    expect(t.validateInput({}).ok).toBe(false)
    expect(t.validateInput({ primary_id: 'p' }).ok).toBe(false)
    expect(t.validateInput({ primary_id: 'p', merge_ids: [] }).ok).toBe(false)
    expect(t.validateInput({ primary_id: 'p', merge_ids: ['a'] }).ok).toBe(true)
  })

  it('dispatch merges', async () => {
    const primary = proposalService.createProposal({ title: 'P', summary: 'P', type: 'feature', source: 'open_scan' })
    const dup = proposalService.createProposal({ title: 'D', summary: 'D', type: 'feature', source: 'open_scan' })
    const out = await tool('merge_proposals').dispatch({
      primary_id: primary.id, merge_ids: [dup.id], rationale: 'same',
    })
    expect(out.id).toBe(primary.id)
    expect(proposalService.getProposal(dup.id).status).toBe('merged')
  })
})

describe('split_proposal tool', () => {
  it('dispatch splits', async () => {
    const source = proposalService.createProposal({ title: 'Split me', summary: 's', type: 'feature', source: 'open_scan' })
    const out = await tool('split_proposal').dispatch({
      source_id: source.id,
      derivatives: [
        { title: 'A', summary: 'a', type: 'feature' },
        { title: 'B', summary: 'b', type: 'improvement' },
      ],
    })
    expect(out.derivatives).toHaveLength(2)
    expect(out.source.status).toBe('split')
  })

  it('validates derivative shape', () => {
    const t = tool('split_proposal')
    expect(t.validateInput({ source_id: 'x', derivatives: [{ title: 'a' }] }).ok).toBe(false)
    expect(t.validateInput({
      source_id: 'x',
      derivatives: [{ title: 'a', summary: 'a', type: 'feature' }],
    }).ok).toBe(true)
  })
})

describe('attach_evidence tool', () => {
  it('dispatch appends', async () => {
    const p = proposalService.createProposal({ title: 'E', summary: 'e', type: 'feature', source: 'open_scan' })
    const out = await tool('attach_evidence').dispatch({
      proposal_id: p.id,
      evidence: { kind: 'url', value: 'https://x' },
    })
    const evidence = JSON.parse(out.evidence_json)
    expect(evidence).toHaveLength(1)
  })
})
