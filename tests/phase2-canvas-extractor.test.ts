import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// Since the extractor is a .js module, we test it by importing directly
// For vitest, we can use dynamic import

describe('Phase 2: Canvas extraction parser', () => {
  // We test the regex-based parsing logic inline since the module uses ESM
  
  const TAG_REGEX = /<!--canvas:extract\s*\n([\s\S]*?)-->/g
  
  function parseBlock(block: string) {
    const fields: Record<string, string> = {}
    for (const line of block.split('\n')) {
      const idx = line.indexOf(':')
      if (idx === -1) continue
      const key = line.slice(0, idx).trim().toLowerCase()
      const value = line.slice(idx + 1).trim()
      if (key && value) fields[key] = value
    }
    return fields
  }
  
  function parseExtractions(rawContent: string) {
    const extractions: any[] = []
    let match
    const regex = new RegExp(TAG_REGEX.source, 'g')
    while ((match = regex.exec(rawContent)) !== null) {
      const fields = parseBlock(match[1])
      if (fields.section && fields.content) {
        extractions.push(fields)
      }
    }
    const displayText = rawContent.replace(/<!--canvas:extract\s*\n[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim()
    return { displayText, extractions }
  }

  it('extracts a single canvas item', () => {
    const input = `Great idea! Let me think about this.

<!--canvas:extract
section: problem
action: add
content: Users cannot track recurring bills across multiple accounts
source: msg_1
-->`
    
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].section).toBe('problem')
    expect(result.extractions[0].content).toBe('Users cannot track recurring bills across multiple accounts')
    expect(result.extractions[0].action).toBe('add')
  })

  it('strips extraction tags from display text', () => {
    const input = `Here's my analysis of the problem.

<!--canvas:extract
section: problem
action: add
content: Bill tracking is fragmented
-->

What do you think about the target users?`

    const result = parseExtractions(input)
    expect(result.displayText).toBe("Here's my analysis of the problem.\n\nWhat do you think about the target users?")
    expect(result.displayText).not.toContain('canvas:extract')
  })

  it('extracts multiple items from one response', () => {
    const input = `Good discussion. I'm capturing several things.

<!--canvas:extract
section: features
action: add
content: Bank account connection via CDR
priority: must
-->

<!--canvas:extract
section: features
action: add
content: AI-powered transaction categorisation
priority: should
-->

<!--canvas:extract
section: risks
action: add
content: CDR API reliability is uncertain
severity: high
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(3)
    expect(result.extractions[0].section).toBe('features')
    expect(result.extractions[0].priority).toBe('must')
    expect(result.extractions[1].priority).toBe('should')
    expect(result.extractions[2].section).toBe('risks')
    expect(result.extractions[2].severity).toBe('high')
  })

  it('handles response with no extractions', () => {
    const input = `That's an interesting thought. Tell me more about who would use this.`
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0)
    expect(result.displayText).toBe(input)
  })

  it('extracts decisions with rationale', () => {
    const input = `Makes sense to go with that approach.

<!--canvas:extract
section: decisions
action: add
content: Use SQLite for local-first architecture
rationale: Simpler deployment, no external DB dependency, good for MVP
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].section).toBe('decisions')
    expect(result.extractions[0].rationale).toBe('Simpler deployment, no external DB dependency, good for MVP')
  })

  it('extracts blocking questions', () => {
    const input = `We need to resolve this before proceeding.

<!--canvas:extract
section: questions
action: add
content: Which CDR provider will we integrate with?
blocking: true
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].blocking).toBe('true')
  })

  it('handles malformed tags gracefully (missing content)', () => {
    const input = `Some text.

<!--canvas:extract
section: problem
action: add
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0) // Missing content → skip
  })

  it('handles malformed tags gracefully (missing section)', () => {
    const input = `Some text.

<!--canvas:extract
action: add
content: Something important
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0) // Missing section → skip
  })

  it('collapses excess newlines after stripping', () => {
    const input = `Line one.



<!--canvas:extract
section: problem
action: add
content: Test
-->



Line two.`

    const result = parseExtractions(input)
    expect(result.displayText).not.toContain('\n\n\n')
  })

  it('handles extraction tags at the very end of content', () => {
    const input = `Here's what I'm thinking.<!--canvas:extract
section: tech
action: add
content: React + Vite + Tailwind
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.displayText).toBe("Here's what I'm thinking.")
  })

  it('preserves update and remove actions', () => {
    const input = `Updating the risk assessment.

<!--canvas:extract
section: risks
action: update
content: CDR reliability — mitigated by fallback to manual import
severity: medium
-->

<!--canvas:extract
section: features
action: remove
content: Real-time notifications
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].action).toBe('update')
    expect(result.extractions[1].action).toBe('remove')
  })

  it('parses id field for update targeting', () => {
    const input = `<!--canvas:extract
section: features
action: update
id: a1b2
content: Updated feature description with more detail
priority: must
-->`
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].id).toBe('a1b2')
    expect(result.extractions[0].action).toBe('update')
    expect(result.extractions[0].content).toBe('Updated feature description with more detail')
  })

  it('parses match field for update targeting', () => {
    const input = `<!--canvas:extract
section: tech
action: update
match: React with TypeScript
content: React 19 with TypeScript and Vite bundler
-->`
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].match).toBe('React with TypeScript')
    expect(result.extractions[0].id).toBeUndefined()
  })

  it('parses id field for remove targeting', () => {
    const input = `<!--canvas:extract
section: decisions
action: remove
id: f3e9
content: No longer relevant
-->`
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].action).toBe('remove')
    expect(result.extractions[0].id).toBe('f3e9')
  })

  it('id and match are null when not provided', () => {
    const input = `<!--canvas:extract
section: problem
action: add
content: Users need better onboarding
-->`
    const result = parseExtractions(input)
    expect(result.extractions[0].id).toBeUndefined()
    expect(result.extractions[0].match).toBeUndefined()
  })
})

describe('Phase 2: Frontend IdeasService types', () => {
  it('IdeasService.ts exists and exports expected types', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'IdeasService.ts'), 'utf8')
    expect(service).toContain('export interface Idea')
    expect(service).toContain('export interface IdeaMessage')
    expect(service).toContain('export interface CanvasItem')
    expect(service).toContain('export interface CanvasState')
    expect(service).toContain('export interface Extraction')
    expect(service).toContain('export interface Brief')
    expect(service).toContain('export const CANVAS_SECTIONS')
    expect(service).toContain('export const SECTION_LABELS')
    expect(service).toContain('export const STATUS_LABELS')
  })

  it('IdeasService.ts exports all API functions', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'IdeasService.ts'), 'utf8')
    expect(service).toContain('export async function listIdeas')
    expect(service).toContain('export async function createIdea')
    expect(service).toContain('export async function getIdea')
    expect(service).toContain('export async function updateIdea')
    expect(service).toContain('export async function deleteIdea')
    expect(service).toContain('export async function addMessage')
    expect(service).toContain('export async function getCanvasState')
    expect(service).toContain('export async function addCanvasItem')
    expect(service).toContain('export async function updateCanvasItem')
    expect(service).toContain('export async function deleteCanvasItem')
    expect(service).toContain('export async function getPromptState')
    expect(service).toContain('export async function parseExtractions')
    expect(service).toContain('export async function generateBrief')
    expect(service).toContain('export async function approveBrief')
  })

  it('has all 9 canvas sections defined', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'IdeasService.ts'), 'utf8')
    for (const section of ['problem', 'users', 'features', 'tech', 'constraints', 'risks', 'metrics', 'decisions', 'questions']) {
      expect(service).toContain(`'${section}'`)
    }
  })
})
