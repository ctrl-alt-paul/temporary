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

// ─── Phase C: Session management ────────────────────────────────────────────

describe('Project Chat Phase C: session management', () => {
  it('migration 031 creates sessions table', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '031_chat_sessions.sql'), 'utf8')
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS project_chat_sessions')
    expect(migration).toContain('project_id TEXT NOT NULL')
    expect(migration).toContain('title TEXT')
    expect(migration).toContain('summary TEXT')
    expect(migration).toContain("status TEXT NOT NULL DEFAULT 'active'")
    expect(migration).toContain('model_used TEXT')
    expect(migration).toContain('idx_pchat_sessions_project')
  })

  it('migration 031 adds needs_assessment flag to projects', () => {
    const migration = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '031_chat_sessions.sql'), 'utf8')
    expect(migration).toContain('needs_assessment INTEGER NOT NULL DEFAULT 0')
  })

  it('backend service has session CRUD operations', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function listSessions(')
    expect(service).toContain('export function createSession(')
    expect(service).toContain('export function updateSession(')
    expect(service).toContain('export function archiveSession(')
    expect(service).toContain('export function getActiveSession(')
    expect(service).toContain('export function ensureActiveSession(')
    expect(service).toContain('export function getSession(')
  })

  it('backend addMessage accepts sessionId parameter', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function addMessage(projectId, role, content, metaJson = null, sessionId = null)')
    expect(service).toContain('INSERT INTO project_chat_messages (id, project_id, session_id, role, content')
  })

  it('backend addMessage auto-sets session title from first user message', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain("if (role === 'user' && sessionId)")
    expect(service).toContain('if (session && !session.title)')
  })

  it('backend getMessages supports session filtering', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function getMessages(projectId, sessionId = null)')
    expect(service).toContain('WHERE project_id = ? AND session_id = ?')
  })

  it('backend getProjectChatData includes sessions data', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('const sessions = listSessions(projectId)')
    expect(service).toContain('const activeSession = getActiveSession(projectId)')
  })

  it('frontend service has session API functions', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function listSessions(')
    expect(service).toContain('export async function createSession(')
    expect(service).toContain('export async function updateSession(')
    expect(service).toContain('export async function getSessionHistory(')
    expect(service).toContain('export async function ensureSession(')
  })

  it('frontend service has ProjectChatSession type', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export interface ProjectChatSession')
    expect(service).toContain("status: 'active' | 'archived'")
    expect(service).toContain('summary: string | null')
  })

  it('server/index.js has session endpoints', () => {
    const index = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(index).toContain("pathParts[2] === 'sessions'")
    expect(index).toContain("pathParts[2] === 'ensure-session'")
    expect(index).toContain("pathParts[2] === 'clear-assessment'")
    expect(index).toContain("pathParts[4] === 'messages'")
  })
})

// ─── Phase C: Mobile layout polish ──────────────────────────────────────────

describe('Project Chat Phase C: mobile layout', () => {
  it('ProjectChat.tsx uses destructured useGatewayStatus', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('const { isConnected } = useGatewayStatus()')
  })

  it('mobile tab shows actionable count on canvas badge', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('canvas.actionableCount > 0')
  })

  it('has overflow menu for mobile', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('OverflowMenu')
    expect(chat).toContain('MoreVertical')
    expect(chat).toContain('showOverflowMenu')
  })

  it('has session history dropdown', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('SessionHistoryDropdown')
    expect(chat).toContain('showHistoryDropdown')
  })

  it('has session transcript viewer', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('SessionTranscriptViewer')
    expect(chat).toContain('viewingSessionId')
    expect(chat).toContain('Read-only')
  })
})

// ─── Phase C: Import assessment ─────────────────────────────────────────────

describe('Project Chat Phase C: import assessment', () => {
  it('backend has setNeedsAssessment and clearNeedsAssessment', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function clearNeedsAssessment(')
    expect(service).toContain('export function setNeedsAssessment(')
    expect(service).toContain('needs_assessment = 0')
    expect(service).toContain('needs_assessment = 1')
  })

  it('import endpoints set needs_assessment flag', () => {
    const index = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(index).toContain('projectChat.setNeedsAssessment(project.id)')
  })

  it('ProjectChat.tsx auto-triggers analysis for imported projects', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('project.needs_assessment')
    expect(chat).toContain('assessmentTriggeredRef')
    expect(chat).toContain('isImportAssessment')
  })

  it('frontend service has clearNeedsAssessment function', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function clearNeedsAssessment(')
    expect(service).toContain('clear-assessment')
  })
})

// ─── Phase C: Canvas improvements ───────────────────────────────────────────

describe('Project Chat Phase C: canvas improvements', () => {
  it('canvas has drag-to-reorder for proposed tasks', () => {
    const canvas = readFileSync(join(__dirname, '..', 'src', 'components', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
    expect(canvas).toContain('isDraggable')
    expect(canvas).toContain('GripVertical')
    expect(canvas).toContain('onDragStart')
    expect(canvas).toContain('onDragOver')
    expect(canvas).toContain('onDragEnd')
    expect(canvas).toContain('handleDragEnd')
  })

  it('canvas has richer task editing form', () => {
    const canvas = readFileSync(join(__dirname, '..', 'src', 'components', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
    expect(canvas).toContain('TaskEditForm')
    expect(canvas).toContain('STAGE_OPTIONS')
    expect(canvas).toContain('PRIORITY_OPTIONS')
    expect(canvas).toContain('Implementation-ready description')
  })

  it('canvas uses structured editing for proposed_tasks and textarea for other sections', () => {
    const canvas = readFileSync(join(__dirname, '..', 'src', 'components', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
    expect(canvas).toContain('isTask ? (')
    expect(canvas).toContain('<TaskEditForm')
  })

  it('frontend service has reorderCanvasItems function', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function reorderCanvasItems(')
    expect(service).toContain('sort_order')
  })
})

// ─── Phase C: Remove returnToIdeas ──────────────────────────────────────────

describe('Project Chat Phase C: remove returnToIdeas', () => {
  it('ProjectDetail.tsx does not import returnToIdeas', () => {
    const detail = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectDetail.tsx'), 'utf8')
    expect(detail).not.toContain('returnToIdeas')
  })

  it('ProjectDetail.tsx does not have Return to Ideas modal', () => {
    const detail = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectDetail.tsx'), 'utf8')
    expect(detail).not.toContain('Return to Ideas Lab')
    expect(detail).not.toContain('returnToIdeasConfirm')
    expect(detail).not.toContain('returnToIdeasMut')
  })
})

// ─── Phase C: Edge case hardening ───────────────────────────────────────────

describe('Project Chat Phase C: edge case hardening', () => {
  it('apply flow includes warnings array in result', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('warnings: []')
    expect(service).toContain('result.warnings.push(')
  })

  it('ApplyResult type includes warnings field', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('warnings: string[]')
  })

  it('session key includes sessionId for multi-session support', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('`project-chat:${projectId}:${activeSessionId')
  })

  it('gateway status is correctly destructured', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('const { isConnected } = useGatewayStatus()')
    expect(chat).not.toMatch(/const isConnected = useGatewayStatus\(\)/)
  })

  it('stageKeys and currentStageIdx are defined before use in apply flow', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    const stageKeysDefIdx = service.indexOf('const stageKeys = PROJECT_STAGES.map')
    const currentStageDefIdx = service.indexOf('const currentStageIdx = stageKeys.indexOf')
    const firstUsageIdx = service.indexOf('stageKeys.indexOf(data.stage)')
    // stageKeys and currentStageIdx must be defined before first usage
    expect(stageKeysDefIdx).toBeLessThan(firstUsageIdx)
    expect(currentStageDefIdx).toBeLessThan(firstUsageIdx)
  })
})

// ─── Phase C: Session delete ────────────────────────────────────────────────

describe('Project Chat Phase C: session delete', () => {
  it('backend has deleteSession function that removes session and messages', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function deleteSession(sessionId)')
    expect(service).toContain("DELETE FROM project_chat_messages WHERE session_id")
    expect(service).toContain("DELETE FROM project_chat_sessions WHERE id")
  })

  it('backend deleteSession blocks active session deletion', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain("Cannot delete the active session")
  })

  it('server index.js has DELETE route for sessions', () => {
    const index = readFileSync(join(__dirname, '..', 'server', 'index.js'), 'utf8')
    expect(index).toContain("method === 'DELETE'")
    expect(index).toContain('deleteSession(pathParts[3])')
  })

  it('frontend service has deleteSession function', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function deleteSession(')
    expect(service).toContain("method: 'DELETE'")
  })

  it('ProjectChat.tsx imports and uses deleteSession', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('deleteSession')
    expect(chat).toContain('handleDeleteSession')
  })

  it('SessionHistoryDropdown has delete confirmation UI', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('onDeleteSession')
    expect(chat).toContain('confirmDeleteId')
    expect(chat).toContain('Delete?')
  })

  it('SessionTranscriptViewer has delete button', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('onDelete')
    expect(chat).toContain('Trash2')
    expect(chat).toContain('Delete session')
  })
})

// ─── Phase C: Session title editing ─────────────────────────────────────────

describe('Project Chat Phase C: session title editing', () => {
  it('SessionTranscriptViewer supports title renaming', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('onRenameSession')
    expect(chat).toContain('editingTitle')
    expect(chat).toContain('handleSaveTitle')
    expect(chat).toContain('click to rename')
  })

  it('header session title is clickable for editing', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('editingHeaderTitle')
    expect(chat).toContain('headerTitleInput')
    expect(chat).toContain('Click to rename session')
  })

  it('handleRenameSession updates session and invalidates queries', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('handleRenameSession')
    expect(chat).toContain("updateSession(projectId, sessionId, { title })")
  })
})

// ─── Phase C: Pending canvas prompt ─────────────────────────────────────────

describe('Project Chat Phase C: pending canvas prompt', () => {
  it('handleNewSession warns when canvas has items', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('canvas.totalItems > 0')
    expect(chat).toContain('pending change')
    expect(chat).toContain('Canvas items persist across sessions')
  })
})

// ─── Phase C: Summary generation ────────────────────────────────────────────

describe('Project Chat Phase C: summary generation on new session', () => {
  it('requests summary from Dex before archiving session', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('pendingArchiveRef')
    expect(chat).toContain('This session is ending')
    expect(chat).toContain('Write a 2-3 sentence summary')
  })

  it('gateway handler stores summary and archives after response', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'pages', 'ProjectChat.tsx'), 'utf8')
    expect(chat).toContain('pendingArchiveRef.current')
    expect(chat).toContain('summary: displayText.slice(0, 500)')
    expect(chat).toContain('archiveAndCreateNewSessionRef.current()')
  })
})
