/**
 * Phase E §10-D — proposal → project chat round-trip tests.
 * Covers: approveToProjectChat posts a system message tagged with
 * source_proposal_id, target_project_id requirement, project_chat_messages
 * row carries the link, welcome body content.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let proposalService: any
let projectChatService: any
let tmpDir: string
let dbPath: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-roundtrip-'))
  dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  proposalService = await import('../server/services/proposalService.js')
  projectChatService = await import('../server/services/projectChatService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function resetWorld() {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM project_chat_messages').run()
  db.prepare('DELETE FROM project_chat_sessions').run()
  db.prepare('DELETE FROM proposals').run()
  db.prepare('DELETE FROM projects').run()
}

function insertProject(id: string) {
  sqlite.getDb().prepare(
    'INSERT INTO projects (id, name, stage) VALUES (?, ?, ?)',
  ).run(id, `Project ${id}`, 'build')
}

beforeEach(() => resetWorld())

// ─── projectChatService.addMessage parameter ──────────────────────────────

describe('projectChatService.addMessage — source_proposal_id param', () => {
  it('writes source_proposal_id to the project_chat_messages row', () => {
    insertProject('pChat1')
    const proposal = proposalService.createProposal({
      title: 'T', summary: 'S', type: 'feature', source: 'open_scan',
    })
    const msg = projectChatService.addMessage(
      'pChat1', 'assistant', 'hello', null, null, proposal.id,
    )
    const row = sqlite.getDb().prepare(
      'SELECT * FROM project_chat_messages WHERE id = ?',
    ).get(msg.id)
    expect(row.source_proposal_id).toBe(proposal.id)
  })

  it('leaves source_proposal_id null when not provided (backward compat)', () => {
    insertProject('pChat2')
    const msg = projectChatService.addMessage('pChat2', 'user', 'hi')
    const row = sqlite.getDb().prepare(
      'SELECT * FROM project_chat_messages WHERE id = ?',
    ).get(msg.id)
    expect(row.source_proposal_id).toBeNull()
  })
})

// ─── approveToProjectChat posts welcome + link ────────────────────────────

describe('approveToProjectChat — round-trip system message', () => {
  it('posts a system message to the target project chat', async () => {
    insertProject('pRT1')
    const proposal = proposalService.createProposal({
      title: 'Speed up calendar',
      summary: 'Virtualise blocks',
      type: 'project_enhancement',
      source: 'dex_project_review',
      target_project_id: 'pRT1',
    })
    proposalService.approveToProjectChat(proposal.id, 'CEO liked this one')
    // Fire-and-forget dynamic import — wait for async microtask.
    await new Promise(r => setTimeout(r, 50))
    const msg = sqlite.getDb().prepare(
      'SELECT * FROM project_chat_messages WHERE project_id = ? AND source_proposal_id = ?',
    ).get('pRT1', proposal.id)
    expect(msg).toBeDefined()
    expect(msg.role).toBe('assistant')
    expect(msg.content).toContain('Speed up calendar')
    expect(msg.content).toContain(proposal.id)
  })

  it('throws when target_project_id is missing', () => {
    const proposal = proposalService.createProposal({
      title: 'x', summary: 'x', type: 'feature', source: 'open_scan',
    })
    expect(() => proposalService.approveToProjectChat(proposal.id))
      .toThrow(/target_project_id required/)
  })

  it('accepts project_enhancement / project_issue / refactor types', async () => {
    insertProject('pRT2')
    for (const type of ['project_enhancement', 'project_issue', 'refactor']) {
      const p = proposalService.createProposal({
        title: `t-${type}`, summary: 's', type,
        source: 'dex_project_review',
        target_project_id: 'pRT2',
      })
      expect(() => proposalService.approveToProjectChat(p.id)).not.toThrow()
    }
  })

  it('still rejects disallowed types (e.g. market_gap)', () => {
    insertProject('pRT3')
    const proposal = proposalService.createProposal({
      title: 't', summary: 's', type: 'market_gap',
      source: 'open_scan',
      target_project_id: 'pRT3',
    })
    expect(() => proposalService.approveToProjectChat(proposal.id))
      .toThrow(/can be routed to Project Chat/)
  })

  it('welcome message meta carries proposal id + title', async () => {
    insertProject('pRT4')
    const proposal = proposalService.createProposal({
      title: 'Refactor auth module',
      summary: 'Reduce 800-line monolith',
      type: 'refactor',
      source: 'dex_project_review',
      target_project_id: 'pRT4',
    })
    proposalService.approveToProjectChat(proposal.id)
    await new Promise(r => setTimeout(r, 50))
    const msg = sqlite.getDb().prepare(
      'SELECT meta_json FROM project_chat_messages WHERE project_id = ? AND source_proposal_id = ?',
    ).get('pRT4', proposal.id)
    const meta = JSON.parse(msg.meta_json)
    expect(meta.source).toBe('proposal_approval')
    expect(meta.proposal_id).toBe(proposal.id)
    expect(meta.proposal_title).toBe('Refactor auth module')
  })
})
