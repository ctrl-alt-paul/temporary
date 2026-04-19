/**
 * Slice 05.6 follow-up — proposal context injection into project chat
 * system prompt. When a project-chat session was created by
 * approveToProjectChat, proposals.chat_session_id points at that session;
 * the prompt builder injects an "Active Proposal Context" section so
 * Dex anchors its responses to that proposal.
 *
 * Covers:
 *   - buildProposalContextSection returns empty for unknown session
 *   - returns empty for sessions not linked to any proposal
 *   - returns the expected block when a proposal points at the session
 *   - getPromptState(projectId) omits the section (no sessionId passed)
 *   - getPromptState(projectId, sessionId) includes the section when
 *     the session has a linked proposal
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let promptBuilder: any
let proposalService: any
let projectChatService: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-proposal-ctx-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  promptBuilder = await import('../server/prompts/projectChatPromptBuilder.js')
  proposalService = await import('../server/services/proposalService.js')
  projectChatService = await import('../server/services/projectChatService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM project_chat_messages').run()
  db.prepare('DELETE FROM project_chat_sessions').run()
  db.prepare('DELETE FROM proposals').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare(
    `INSERT INTO projects (id, name, stage, status) VALUES ('pCtx', 'Ctx Project', 'maintain', 'active')`,
  ).run()
})

function createProposalWithSession(title: string, summary: string, rationale = 'Because.') {
  const proposal = proposalService.createProposal({
    title,
    summary,
    type: 'project_enhancement',
    source: 'dex_project_review',
    target_project_id: 'pCtx',
    signal_strength: 'strong',
    recommendation_rationale: rationale,
    evidence_json: [
      { kind: 'note', value: 'src/ui/Foo.tsx:42', note: 'magic constant here' },
      { kind: 'note', value: 'src/ui/Foo.tsx:78' },
    ],
  })
  // Drive the approval path to create the session + link it.
  proposalService.approveToProjectChat(proposal.id)
  const refreshed = proposalService.getProposal(proposal.id)
  return { proposalId: proposal.id, sessionId: refreshed.chat_session_id as string }
}

describe('buildProposalContextSection', () => {
  it('returns empty string for unknown session id', () => {
    expect(promptBuilder.buildProposalContextSection('ghost')).toBe('')
  })

  it('returns empty string when the session has no linked proposal', () => {
    const session = projectChatService.createSession('pCtx', { title: 'plain', sessionType: 'chat' })
    expect(promptBuilder.buildProposalContextSection(session.id)).toBe('')
  })

  it('returns a section with title/summary/rationale/evidence when linked', () => {
    const { sessionId } = createProposalWithSession(
      'Name magic numbers',
      'Flash threshold literals.',
      'Clarity + maintainability.',
    )
    const section = promptBuilder.buildProposalContextSection(sessionId)
    expect(section).toMatch(/### Active Proposal Context/)
    expect(section).toMatch(/Name magic numbers/)
    expect(section).toMatch(/Flash threshold literals/)
    expect(section).toMatch(/Clarity \+ maintainability/)
    expect(section).toMatch(/Signal strength:\*\* strong/)
    expect(section).toMatch(/src\/ui\/Foo\.tsx:42/)
    expect(section).toMatch(/magic constant here/)
    expect(section).toMatch(/Anchor your responses to this proposal/)
  })

  it('caps evidence at 3 items to keep the prompt tight', () => {
    const proposal = proposalService.createProposal({
      title: 'Big evidence',
      summary: 'Has many findings.',
      type: 'project_enhancement',
      source: 'dex_project_review',
      target_project_id: 'pCtx',
      signal_strength: 'moderate',
      evidence_json: Array.from({ length: 6 }, (_, i) => ({
        kind: 'note', value: `file-${i}.ts:1`,
      })),
    })
    proposalService.approveToProjectChat(proposal.id)
    const refreshed = proposalService.getProposal(proposal.id)
    const section = promptBuilder.buildProposalContextSection(refreshed.chat_session_id)
    expect(section).toMatch(/file-0\.ts:1/)
    expect(section).toMatch(/file-2\.ts:1/)
    expect(section).not.toMatch(/file-3\.ts:1/)
  })
})

describe('getPromptState proposal context integration', () => {
  it('omits the section when no sessionId is passed', () => {
    const { systemPrompt } = projectChatService.getPromptState('pCtx')
    expect(systemPrompt).not.toMatch(/### Active Proposal Context/)
  })

  it('includes the section when sessionId is a proposal session', () => {
    const { sessionId } = createProposalWithSession('Linked', 'Via session.')
    const { systemPrompt } = projectChatService.getPromptState('pCtx', sessionId)
    expect(systemPrompt).toMatch(/### Active Proposal Context/)
    expect(systemPrompt).toMatch(/Linked/)
  })

  it('omits the section when sessionId is a plain chat session', () => {
    const session = projectChatService.createSession('pCtx', { title: 'plain', sessionType: 'chat' })
    const { systemPrompt } = projectChatService.getPromptState('pCtx', session.id)
    expect(systemPrompt).not.toMatch(/### Active Proposal Context/)
  })
})
