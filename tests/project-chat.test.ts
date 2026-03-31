import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// ─── Extraction parser tests ────────────────────────────────────────────────

describe('Project Chat: extraction parser (ps:extract tags)', () => {
  const TAG_REGEX = /<!--ps:extract\s*\n([\s\S]*?)-->/g

  function parseBlock(block: string) {
    const fields: Record<string, string> = {}
    let currentKey: string | null = null
    let currentValue = ''

    for (const line of block.split('\n')) {
      const colonIdx = line.indexOf(':')
      if (colonIdx === -1) {
        if (currentKey) currentValue += '\n' + line
        continue
      }
      const key = line.slice(0, colonIdx).trim().toLowerCase()
      const value = line.slice(colonIdx + 1).trim()
      if (['section', 'action', 'content'].includes(key)) {
        if (currentKey) fields[currentKey] = currentValue.trim()
        currentKey = key
        currentValue = value
      } else if (currentKey) {
        currentValue += '\n' + line
      }
    }
    if (currentKey) fields[currentKey] = currentValue.trim()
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
    const displayText = rawContent.replace(/<!--ps:extract\s*\n[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim()
    return { displayText, extractions }
  }

  it('extracts a single proposed task', () => {
    const input = `Great idea! I'll propose a task for that.

<!--ps:extract
section: proposed_tasks
action: add
content: {"title":"Theme system","stage":"build","priority":"high","description":"Build a CSS variable-based theme system."}
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].section).toBe('proposed_tasks')
    expect(result.extractions[0].action).toBe('add')
    const content = JSON.parse(result.extractions[0].content)
    expect(content.title).toBe('Theme system')
    expect(content.stage).toBe('build')
  })

  it('strips extraction tags from display text', () => {
    const input = `Here's what I suggest.

<!--ps:extract
section: decisions
action: add
content: Use CSS variables for theming
-->

What do you think?`

    const result = parseExtractions(input)
    expect(result.displayText).toBe("Here's what I suggest.\n\nWhat do you think?")
    expect(result.displayText).not.toContain('ps:extract')
  })

  it('extracts multiple items from one response', () => {
    const input = `I'll add the tasks and a question.

<!--ps:extract
section: proposed_tasks
action: add
content: {"title":"Auth system","stage":"build","priority":"high","description":"Build JWT auth."}
-->

<!--ps:extract
section: proposed_tasks
action: add
content: {"title":"Auth tests","stage":"test","priority":"medium","description":"Test all auth flows."}
-->

<!--ps:extract
section: questions
action: add
content: Should we support OAuth2 or just email/password?
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(3)
    expect(result.extractions[0].section).toBe('proposed_tasks')
    expect(result.extractions[1].section).toBe('proposed_tasks')
    expect(result.extractions[2].section).toBe('questions')
  })

  it('handles response with no extractions', () => {
    const input = 'Tell me more about what you want to build.'
    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0)
    expect(result.displayText).toBe(input)
  })

  it('handles removal extractions', () => {
    const input = `Removing the analytics task as requested.

<!--ps:extract
section: removals
action: add
content: Remove analytics dashboard — descoped per CEO
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    expect(result.extractions[0].section).toBe('removals')
  })

  it('handles brief changes', () => {
    const input = `I'll note the scope change.

<!--ps:extract
section: brief_changes
action: add
content: Add dark mode support to project requirements
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].section).toBe('brief_changes')
  })

  it('handles task changes', () => {
    const input = `Merging those tasks.

<!--ps:extract
section: task_changes
action: add
content: Merge "Auth endpoints" + "Auth middleware" into single "Auth system" task
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].section).toBe('task_changes')
  })

  it('skips malformed tags (missing content)', () => {
    const input = `Some text.

<!--ps:extract
section: proposed_tasks
action: add
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0)
  })

  it('skips malformed tags (missing section)', () => {
    const input = `Some text.

<!--ps:extract
action: add
content: Something
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(0)
  })

  it('handles multi-line JSON content for proposed tasks', () => {
    const input = `Adding a complex task.

<!--ps:extract
section: proposed_tasks
action: add
content: {"title":"Payment system","stage":"build","priority":"critical","description":"Build Stripe integration with webhooks, subscription management, and invoice generation. Handle failed payments with retry logic."}
-->`

    const result = parseExtractions(input)
    expect(result.extractions).toHaveLength(1)
    const content = JSON.parse(result.extractions[0].content)
    expect(content.title).toBe('Payment system')
    expect(content.priority).toBe('critical')
  })

  it('collapses excess newlines after stripping', () => {
    const input = `Line one.



<!--ps:extract
section: decisions
action: add
content: Use SQLite
-->



Line two.`

    const result = parseExtractions(input)
    expect(result.displayText).not.toContain('\n\n\n')
  })

  it('preserves update and remove actions', () => {
    const input = `Updating the plan.

<!--ps:extract
section: decisions
action: update
content: Switched from Postgres to SQLite for local-first
-->

<!--ps:extract
section: proposed_tasks
action: remove
content: Remove deprecated task
-->`

    const result = parseExtractions(input)
    expect(result.extractions[0].action).toBe('update')
    expect(result.extractions[1].action).toBe('remove')
  })
})

// ─── Frontend service type/export tests ─────────────────────────────────────

describe('Project Chat: frontend service exports', () => {
  it('ProjectChatService.ts exports expected types', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export type ProjectChatSection')
    expect(service).toContain('export interface ProjectChatMessage')
    expect(service).toContain('export interface ProjectCanvasItem')
    expect(service).toContain('export interface ProjectCanvasState')
    expect(service).toContain('export interface ProjectChatExtraction')
    expect(service).toContain('export interface ApplyResult')
    expect(service).toContain('export const CANVAS_SECTIONS')
    expect(service).toContain('export const SECTION_LABELS')
    expect(service).toContain('export const ACTIONABLE_SECTIONS')
  })

  it('ProjectChatService.ts exports Phase B types', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export interface BriefVersion')
    expect(service).toContain('export interface AnalysisResult')
  })

  it('ProjectChatService.ts exports all API functions', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function getProjectChatData')
    expect(service).toContain('export async function addMessage')
    expect(service).toContain('export async function getPromptState')
    expect(service).toContain('export async function parseExtractions')
    expect(service).toContain('export async function addCanvasItem')
    expect(service).toContain('export async function updateCanvasItem')
    expect(service).toContain('export async function deleteCanvasItem')
    expect(service).toContain('export async function applyCanvasItems')
  })

  it('ProjectChatService.ts exports Phase B API functions', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function getBriefVersions')
    expect(service).toContain('export async function createBriefVersion')
    expect(service).toContain('export async function triggerAnalysis')
    expect(service).toContain('export async function getChatModelInfo')
    expect(service).toContain('export function resolveEffectiveChatModel')
    expect(service).toContain('export async function setChatModel')
  })

  it('has all 6 project chat canvas sections', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    for (const section of ['proposed_tasks', 'task_changes', 'removals', 'brief_changes', 'decisions', 'questions']) {
      expect(service).toContain(`'${section}'`)
    }
  })

  it('defines 4 actionable sections', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    // ACTIONABLE_SECTIONS should have proposed_tasks, task_changes, removals, brief_changes
    expect(service).toContain("'proposed_tasks', 'task_changes', 'removals', 'brief_changes'")
  })
})

// ─── Server-side file structure tests ───────────────────────────────────────

describe('Project Chat: server-side files exist', () => {
  it('migration file exists with correct tables', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '029_project_chat.sql'), 'utf8')
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS project_chat_canvas')
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS project_chat_messages')
    expect(migration).toContain('project_id TEXT NOT NULL')
    expect(migration).toContain('FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE')
    expect(migration).toContain('idx_pchat_canvas_project')
    expect(migration).toContain('idx_pchat_messages_project')
  })

  it('extractor service exists with expected exports', () => {
    const extractor = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatExtractor.js'), 'utf8')
    expect(extractor).toContain('export function parseProjectChatExtractions')
    expect(extractor).toContain('export function buildProjectChatSystemPrompt')
    expect(extractor).toContain('VALID_SECTIONS')
    expect(extractor).toContain('SECTION_LABELS')
    expect(extractor).toContain('proposed_tasks')
    expect(extractor).toContain('ps:extract')
  })

  it('chat service exists with expected exports', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function getMessages')
    expect(service).toContain('export function addMessage')
    expect(service).toContain('export function getCanvasItems')
    expect(service).toContain('export function getCanvasState')
    expect(service).toContain('export function addCanvasItem')
    expect(service).toContain('export function updateCanvasItem')
    expect(service).toContain('export function deleteCanvasItem')
    expect(service).toContain('export function getPromptState')
    expect(service).toContain('export function applyCanvasItems')
    expect(service).toContain('export function getProjectChatData')
  })

  it('chat service exports Phase B functions', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function getBriefVersions')
    expect(service).toContain('export function createBriefVersion')
    expect(service).toContain('export async function analyseProject')
  })

  it('server index.js includes project-chat endpoints', () => {
    const index = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(index).toContain("import * as projectChat from './services/projectChatService.js'")
    expect(index).toContain("import { parseProjectChatExtractions } from './services/projectChatExtractor.js'")
    expect(index).toContain("'project-chat'")
    expect(index).toContain('prompt-state')
    expect(index).toContain('parse-extractions')
    expect(index).toContain("pathParts[2] === 'apply'")
  })

  it('server index.js includes Phase B endpoints', () => {
    const index = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(index).toContain("'briefs'")
    expect(index).toContain("'analyse'")
    expect(index).toContain("'chat-model'")
  })
})

// ─── Phase B: migration file tests ──────────────────────────────────────────

describe('Project Chat Phase B: migration 030', () => {
  it('migration 030 exists with briefs table recreation', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '030_phase_b_briefs_intelligence.sql'), 'utf8')
    expect(migration).toContain('briefs_new')
    expect(migration).toContain('idea_id TEXT,')
    expect(migration).toContain('DROP TABLE briefs')
    expect(migration).toContain('ALTER TABLE briefs_new RENAME TO briefs')
  })

  it('migration 030 adds chat_model to projects', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '030_phase_b_briefs_intelligence.sql'), 'utf8')
    expect(migration).toContain('chat_model TEXT')
    expect(migration).toContain('ALTER TABLE projects ADD COLUMN chat_model')
  })

  it('migration 030 creates analysis cache table', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '030_phase_b_briefs_intelligence.sql'), 'utf8')
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS project_analysis_cache')
    expect(migration).toContain('scope TEXT')
    expect(migration).toContain('result TEXT NOT NULL')
    expect(migration).toContain('commit_hash TEXT')
    expect(migration).toContain('cost_usd REAL')
    expect(migration).toContain('idx_analysis_cache_project')
  })
})

// ─── Phase B: system prompt enhancements ────────────────────────────────────

describe('Project Chat Phase B: enhanced system prompt', () => {
  it('system prompt includes Phase B behaviour rules', () => {
    const extractor = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatExtractor.js'), 'utf8')
    expect(extractor).toContain('Discuss before extracting')
    expect(extractor).toContain('Signal brief impact')
    expect(extractor).toContain('Leverage project context')
    expect(extractor).toContain("Don't over-extract")
  })

  it('system prompt handles no-brief projects', () => {
    const extractor = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatExtractor.js'), 'utf8')
    expect(extractor).toContain('This project has no brief yet')
    expect(extractor).toContain('analyse the codebase and draft a v1.0 brief')
  })

  it('system prompt includes analysis availability hint', () => {
    const extractor = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatExtractor.js'), 'utf8')
    expect(extractor).toContain('Code analysis available')
    expect(extractor).toContain('Code analysis unavailable')
  })

  it('system prompt notes brief versioning on apply', () => {
    const extractor = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatExtractor.js'), 'utf8')
    expect(extractor).toContain('creates new brief version on Apply')
  })
})

// ─── Routing tests ──────────────────────────────────────────────────────────

describe('Project Chat: routing and navigation', () => {
  it('App.tsx has project chat route', () => {
    const app = readFileSync(join(__dirname, '..', 'src', 'App.tsx'), 'utf8')
    expect(app).toContain("import ProjectChat from '@/pages/ProjectChat'")
    expect(app).toContain('/projects/:id/chat')
    expect(app).toContain('ProjectChat')
  })

  it('ProjectDetail.tsx has Project Chat button instead of Discuss', () => {
    const detail = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectDetail.tsx'), 'utf8')
    expect(detail).toContain('Project Chat')
    expect(detail).toContain('/chat')
  })
})
