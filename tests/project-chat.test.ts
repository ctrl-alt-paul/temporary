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
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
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
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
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
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
    for (const section of ['proposed_tasks', 'task_changes', 'removals', 'brief_changes', 'decisions', 'questions']) {
      expect(service).toContain(`'${section}'`)
    }
  })

  it('defines 4 actionable sections', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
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
    expect(extractor).toContain('VALID_PROJECT_CHAT_SECTIONS')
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
    expect(service).toContain('applyCanvasItems')
    expect(service).toContain('export function getProjectChatData')
  })

  it('chat service exports Phase B functions (via re-export or direct)', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('getBriefVersions')
    expect(service).toContain('createBriefVersion')
    expect(service).toContain('analyseProject')
    // Actual definitions live in extracted modules
    const briefSvc = readFileSync(join(__dirname, '..', 'server', 'services', 'briefService.js'), 'utf8')
    expect(briefSvc).toContain('export function getBriefVersions')
    expect(briefSvc).toContain('export function createBriefVersion')
    const analysisSvc = readFileSync(join(__dirname, '..', 'server', 'services', 'codeAnalysisService.js'), 'utf8')
    expect(analysisSvc).toContain('export async function analyseProject')
  })

  it('server routes/projectChat.js includes project-chat endpoints', () => {
    const routeSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(routeSrc).toContain("import * as projectChat from '../services/projectChatService.js'")
    expect(routeSrc).toContain("import { parseProjectChatExtractions } from '../services/projectChatExtractor.js'")
    expect(routeSrc).toContain("'/api/project-chat/:id'")
    expect(routeSrc).toContain('prompt-state')
    expect(routeSrc).toContain('parse-extractions')
    expect(routeSrc).toContain("'/api/project-chat/:id/apply'")
  })

  it('server routes/projectChat.js includes Phase B endpoints', () => {
    const routeSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(routeSrc).toContain("'/api/project-chat/:id/briefs'")
    expect(routeSrc).toContain("'/api/project-chat/:id/analyse'")
    expect(routeSrc).toContain("'/api/project-chat/:id/chat-model'")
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

// Phase B system prompt tests removed — buildProjectChatSystemPrompt was deprecated
// and deleted in R12. Active prompt is in projectChatService.buildCliSystemPrompt.

// ─── Routing tests ──────────────────────────────────────────────────────────

describe('Project Chat: routing and navigation', () => {
  it('App.tsx has project chat route', () => {
    const app = readFileSync(join(__dirname, '..', 'src', 'app', 'App.tsx'), 'utf8')
    expect(app).toContain("import ProjectChatPage from '@/features/project/ProjectChatPage'")
    expect(app).toContain('/projects/:id/chat')
    expect(app).toContain('ProjectChatPage')
  })

  it('ProjectDetailPage.tsx has Project Chat button instead of Discuss', () => {
    const detail = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf8')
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
    expect(service).toContain('sessionRepo.addMessage(')
  })

  it('backend addMessage auto-sets session title from first user message', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain("if (role === 'user' && sessionId)")
    expect(service).toContain('if (session && !session.title)')
  })

  it('backend getMessages supports session filtering', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function getMessages(projectId, sessionId = null)')
    expect(service).toContain('sessionRepo.findMessagesBySession(projectId, sessionId)')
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
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
    expect(service).toContain('export interface ProjectChatSession')
    expect(service).toContain("status: 'active' | 'archived'")
    expect(service).toContain('summary: string | null')
  })

  it('server routes/projectChat.js has session endpoints', () => {
    const routeSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(routeSrc).toContain("'/api/project-chat/:id/sessions'")
    expect(routeSrc).toContain("'/api/project-chat/:id/ensure-session'")
    expect(routeSrc).toContain("'/api/project-chat/:id/clear-assessment'")
    expect(routeSrc).toContain("'/api/project-chat/:id/sessions/:sid/messages'")
  })
})

// ─── Phase C: Mobile layout polish ──────────────────────────────────────────

describe('Project Chat Phase C: mobile layout', () => {
  it('ProjectChat.tsx uses streamChatMessage instead of gateway', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('streamChatMessage')
    expect(chat).not.toContain('useGatewayStatus')
  })

  it('mobile tab shows actionable count on canvas badge', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('canvas.actionableCount > 0')
  })

  it('has overflow menu for mobile', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('OverflowMenu')
    expect(chat).toContain('MoreVertical')
    expect(chat).toContain('showOverflowMenu')
  })

  it('has session history dropdown', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('SessionHistoryDropdown')
    expect(chat).toContain('showHistoryDropdown')
  })

  it('has session transcript viewer', () => {
    const viewer = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'SessionTranscriptViewer.tsx'), 'utf8')
    expect(viewer).toContain('SessionTranscriptViewer')
    expect(viewer).toContain('sessionId')
    expect(viewer).toContain('Read-only')
    // Parent page imports and wires up viewingSessionId
    const page = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(page).toContain('viewingSessionId')
  })
})

// ─── Phase C: Import assessment ─────────────────────────────────────────────

describe('Project Chat Phase C: import assessment', () => {
  it('backend has setNeedsAssessment and clearNeedsAssessment', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain('export function clearNeedsAssessment(')
    expect(service).toContain('export function setNeedsAssessment(')
    expect(service).toContain("'needs_assessment', 0")
    expect(service).toContain("'needs_assessment', 1")
  })

  it('import endpoints set needs_assessment flag', () => {
    const importRoute = readFileSync(join(__dirname, '..', 'server', 'routes', 'import.js'), 'utf8')
    expect(importRoute).toContain('projectChat.setNeedsAssessment(project.id)')
  })

  it('ProjectChat.tsx auto-triggers analysis for imported projects', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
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
    const canvas = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
    expect(canvas).toContain('isDraggable')
    expect(canvas).toContain('GripVertical')
    expect(canvas).toContain('onDragStart')
    expect(canvas).toContain('onDragOver')
    expect(canvas).toContain('onDragEnd')
    expect(canvas).toContain('handleDragEnd')
  })

  it('canvas has richer task editing form', () => {
    const canvas = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
    expect(canvas).toContain('TaskEditForm')
    expect(canvas).toContain('STAGE_OPTIONS')
    expect(canvas).toContain('PRIORITY_OPTIONS')
    expect(canvas).toContain('Implementation-ready description')
  })

  it('canvas uses structured editing for proposed_tasks and textarea for other sections', () => {
    const canvas = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatCanvas.tsx'), 'utf8')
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
    const detail = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf8')
    expect(detail).not.toContain('returnToIdeas')
  })

  it('ProjectDetail.tsx does not have Return to Ideas modal', () => {
    const detail = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectDetailPage.tsx'), 'utf8')
    expect(detail).not.toContain('Return to Ideas Lab')
    expect(detail).not.toContain('returnToIdeasConfirm')
    expect(detail).not.toContain('returnToIdeasMut')
  })
})

// ─── Phase C: Edge case hardening ───────────────────────────────────────────

describe('Project Chat Phase C: edge case hardening', () => {
  it('apply flow includes warnings array in result', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'canvasApplyService.js'), 'utf8')
    expect(service).toContain('warnings: []')
    expect(service).toContain('result.warnings.push(')
  })

  it('ApplyResult type includes warnings field', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
    expect(service).toContain('warnings: string[]')
  })

  it('session management passes sessionId to streamChatMessage', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('sessionId: activeSessionId')
  })

  it('no gateway dependency for chat sends', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).not.toContain('useGatewayStatus')
    expect(chat).not.toContain('gateway.onEvent')
    expect(chat).not.toContain('patchSession')
  })

  it('stageKeys and currentStageIdx are defined before use in apply flow', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'canvasApplyService.js'), 'utf8')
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
    expect(service).toContain('sessionRepo.deleteSession(sessionId)')
  })

  it('backend deleteSession blocks active session deletion', () => {
    const service = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(service).toContain("Cannot delete the active session")
  })

  it('server routes/projectChat.js has DELETE route for sessions', () => {
    const routeSrc = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(routeSrc).toContain("router.delete(")
    expect(routeSrc).toContain('deleteSession(')
  })

  it('frontend service has deleteSession function', () => {
    const service = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(service).toContain('export async function deleteSession(')
    expect(service).toContain("method: 'DELETE'")
  })

  it('ProjectChat.tsx imports and uses deleteSession', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('deleteSession')
    expect(chat).toContain('handleDeleteSession')
  })

  it('SessionHistoryDropdown has delete confirmation UI', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'SessionHistoryDropdown.tsx'), 'utf8')
    expect(chat).toContain('onDeleteSession')
    expect(chat).toContain('confirmDeleteId')
    expect(chat).toContain('Delete?')
  })

  it('SessionTranscriptViewer has delete button', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'SessionTranscriptViewer.tsx'), 'utf8')
    expect(chat).toContain('onDelete')
    expect(chat).toContain('Trash2')
    expect(chat).toContain('Delete session')
  })
})

// ─── Phase C: Session title editing ─────────────────────────────────────────

describe('Project Chat Phase C: session title editing', () => {
  it('SessionTranscriptViewer supports title renaming', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'SessionTranscriptViewer.tsx'), 'utf8')
    expect(chat).toContain('onRenameSession')
    expect(chat).toContain('editingTitle')
    expect(chat).toContain('handleSaveTitle')
    expect(chat).toContain('click to rename')
  })

  it('header session title is clickable for editing', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('editingHeaderTitle')
    expect(chat).toContain('headerTitleInput')
    expect(chat).toContain('Click to rename session')
  })

  it('handleRenameSession updates session and invalidates queries', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('handleRenameSession')
    expect(chat).toContain("updateSession(projectId, sessionId, { title })")
  })
})

// ─── Phase C: Pending canvas prompt ─────────────────────────────────────────

describe('Project Chat Phase C: pending canvas prompt', () => {
  it('handleNewSession warns when canvas has items', () => {
    const chat = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(chat).toContain('canvas.totalItems > 0')
    expect(chat).toContain('pending change')
    expect(chat).toContain('Canvas items persist across sessions')
  })
})

// ─── Phase D: Claude CLI integration ─────────────────────────────────────────

describe('Phase D: JSON schema for Claude CLI structured output', () => {
  it('schema file exists with correct structure', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatSchema.json'), 'utf8'))
    expect(schema.type).toBe('object')
    expect(schema.required).toContain('reply')
    expect(schema.required).toContain('operations')
    expect(schema.properties.reply.type).toBe('string')
    expect(schema.properties.operations.type).toBe('array')
  })

  it('schema supports all operation types', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatSchema.json'), 'utf8'))
    const opEnum = schema.properties.operations.items.properties.op.enum
    expect(opEnum).toContain('add_task')
    expect(opEnum).toContain('remove_task')
    expect(opEnum).toContain('edit_task')
    expect(opEnum).toContain('reorder')
    expect(opEnum).toContain('add_decision')
    expect(opEnum).toContain('add_question')
    expect(opEnum).toContain('brief_change')
  })

  it('schema has required fields for add_task', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatSchema.json'), 'utf8'))
    const props = schema.properties.operations.items.properties
    expect(props.title).toBeDefined()
    expect(props.description).toBeDefined()
    expect(props.stage).toBeDefined()
    expect(props.priority).toBeDefined()
    expect(props.sort_order).toBeDefined()
  })

  it('schema stage enum matches PROJECT_STAGES pipeline keys', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatSchema.json'), 'utf8'))
    const stageEnum = schema.properties.operations.items.properties.stage.enum
    expect(stageEnum).toEqual(['idea', 'brief', 'spec', 'design', 'build', 'test', 'launch', 'maintain', 'grow'])
  })
})

describe('Phase D: CLI session ID in database', () => {
  it('migration 032 adds cli_session_id column', () => {
    const sql = readFileSync(join(__dirname, '..', 'server', 'db', 'migrations', '032_cli_session_id.sql'), 'utf8')
    expect(sql).toContain('ALTER TABLE project_chat_sessions')
    expect(sql).toContain('cli_session_id TEXT')
  })
})

describe('Phase D: cliEngineService dual-mode support', () => {
  it('buildChatArgs supports inline systemPrompt via --append-system-prompt', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    expect(src).toContain("'--append-system-prompt'")
    // Inline prompt preferred over file
    expect(src).toContain('if (systemPrompt)')
  })

  it('buildChatArgs falls back to --append-system-prompt-file when no inline prompt', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    expect(src).toContain("'--append-system-prompt-file'")
    expect(src).toContain('else if (systemPromptFile)')
  })

  it('buildChatArgs accepts jsonSchema as inline string (not file path)', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    expect(src).toContain("'--json-schema'")
    // Schema only applied in structured mode
    expect(src).toContain('if (jsonSchema && isStructured)')
  })

  it('spawnCliChatStream supports responseMode and inline systemPrompt', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'cliEngineService.js'), 'utf8')
    expect(src).toContain('export function spawnCliChatStream(')
    expect(src).toContain("responseMode = 'streaming'")
    expect(src).toContain("systemPrompt = null")
    expect(src).toContain("const isStructured = responseMode === 'structured'")
  })

  it('structured mode uses --output-format json with --json-schema via engine', () => {
    const engineSrc = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    // Engine builds args with format based on isStructured
    expect(engineSrc).toContain("isStructured ? 'json' : 'stream-json'")
    // spawnCliChatStream delegates arg building to engine
    const svcSrc = readFileSync(join(__dirname, '..', 'server', 'services', 'cliEngineService.js'), 'utf8')
    expect(svcSrc).toContain('claudeCodeEngine.buildChatArgs')
  })

  it('parseJsonResult reads structured_output field', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    expect(src).toContain('function parseJsonResult(')
    expect(src).toContain('json.structured_output')
  })

  it('stderr is captured for debugging', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'cliEngineService.js'), 'utf8')
    expect(src).toContain("stderr += data.toString()")
    expect(src).not.toContain("/* discard stderr for chat */")
  })

  it('spawnCliChatStream does not use shell: true (matches spawnCliEngine)', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'cliEngineService.js'), 'utf8')
    // Extract the spawnCliChatStream function body
    const chatStreamIdx = src.indexOf('export function spawnCliChatStream(')
    const chatStreamBody = src.slice(chatStreamIdx, chatStreamIdx + 2000)
    // Should not have shell: true — tilde expansion happens in the caller
    expect(chatStreamBody).not.toContain('shell: true')
    expect(chatStreamBody).not.toContain('shell:true')
  })

  it('buildChatArgs passes --disallowedTools only when set (Project Chat strips Write/Edit)', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'engines', 'claudeCodeEngine.js'), 'utf8')
    expect(src).toContain("if (disallowedTools) args.push('--disallowedTools', disallowedTools)")
  })

  it('spawnCliChatStream defaults disallowedTools to Write,Edit', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'cliEngineService.js'), 'utf8')
    const idx = src.indexOf('export function spawnCliChatStream(')
    const body = src.slice(idx, idx + 900)
    expect(body).toContain("disallowedTools = 'Write,Edit'")
    expect(body).toContain('disallowedTools,')
  })
})

describe('Phase D: projectChatService prompt builder', () => {
  it('builds task text with IDs, sort_order, and descriptions', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('SELECT id, title, description, status, stage, priority, sort_order FROM tasks')
    expect(src).toContain('| sort | id | title | stage | status | priority | description |')
  })

  it('system prompt includes behaviour rules about when to propose operations', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('Do NOT propose operations until the CEO explicitly confirms')
    expect(src).toContain('Prefer edit_task over remove+add')
    expect(src).toContain('If you\'re unsure whether something is confirmed, ask')
  })

  it('system prompt includes available stages', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('### Available Stages')
    expect(src).toContain('availableStages')
  })

  it('system prompt includes operations schema instructions', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('Valid ops: add_task, remove_task, edit_task, reorder, add_decision, add_question, brief_change')
    expect(src).toContain('Do not invent task IDs')
  })

  it('system prompt states cwd, no file writes, and reconcile-before-mutate', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('working directory = this project\'s repository root')
    expect(src).toContain('Do not create, edit, or delete files')
    expect(src).toContain('### Before any task mutation (reconcile)')
  })

  it('task prompt includes next_recommended_sort_order and placement rules', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'prompts', 'projectChatPromptBuilder.js'), 'utf8')
    expect(src).toContain('next_recommended_sort_order')
    expect(src).toContain('TASK_SORT_PLACEMENT_RULES')
    expect(src).toContain('export function getNextRecommendedSortOrder(')
    expect(src).toContain('export function normalizeSortOrderForNewTask(')
    // Re-exports still present in projectChatService for backward compat
    const svc = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(svc).toContain('getNextRecommendedSortOrder')
    expect(svc).toContain('normalizeSortOrderForNewTask')
  })
})

describe('Phase D: operation validation (processCliOperations)', () => {
  it('processCliOperations is exported', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain('export function processCliOperations(')
  })

  it('validates unknown task IDs are rejected', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain('taskIds.has(op.task_id)')
    expect(src).toContain('Task ID')
    expect(src).toContain('not found')
  })

  it('validates add_task requires title, description, stage, and integer sort_order', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain("op.op === 'add_task'")
    expect(src).toContain('add_task requires title and description')
    expect(src).toContain('add_task requires a valid pipeline stage')
    expect(src).toContain('add_task requires integer sort_order')
    expect(src).toContain('isValidIntegerSortOrder')
  })

  it('validates edit_task updates and reorder sort_order', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain("op.op === 'edit_task'")
    expect(src).toContain('edit_task requires updates object')
    expect(src).toContain('edit_task updates.stage must be a pipeline stage')
    expect(src).toContain("op.op === 'reorder'")
    expect(src).toContain('reorder requires integer sort_order')
  })
})

describe('Phase D: applyCanvasItems task_changes persistence', () => {
  it('applies task_changes via taskService.updateTask for edit and reorder shapes', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'canvasApplyService.js'), 'utf8')
    expect(src).toContain("case 'task_changes'")
    expect(src).toContain('taskService.updateTask(tid, filtered)')
    expect(src).toContain("taskService.updateTask(tid, { sort_order: so })")
    expect(src).toContain("type: 'edit'")
    expect(src).toContain("type: 'reorder'")
  })
})

describe('Phase D: context refresh functions', () => {
  it('getProjectContextRefresh includes non-actionable warning', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain('System context refresh — no action required')
    expect(src).toContain('not a user request. Do not generate operations')
  })

  it('getPostApplyContext includes task update message', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain('Tasks were updated since your last response')
    expect(src).toContain('getNextRecommendedSortOrder(projectId)')
  })

  it('buildTaskCorrectionPrompt exists for auto-correction', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'services', 'projectChatService.js'), 'utf8')
    expect(src).toContain('export function buildTaskCorrectionPrompt(')
    expect(src).toContain('Some operations referenced invalid task IDs')
    expect(src).toContain('Please retry with correct IDs')
  })
})

describe('Phase D: SSE stream endpoint', () => {
  const chatRoutePath = join(__dirname, '..', 'server', 'routes', 'projectChat.js')

  it('routes/projectChat.js has SSE stream route', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("'/api/project-chat/:id/stream'")
    expect(src).toContain('setupSseResponse(res')
    expect(src).toContain('spawnCliChatStream')
  })

  it('SSE route stores CLI session ID on session', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain('cli_session_id: result.sessionId')
  })

  it('SSE route validates operations via processCliOperations', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain('processCliOperations(projectId, operations)')
  })

  it('SSE route checks result.error before processing', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain('if (result.error)')
    expect(src).toContain('CLI error')
  })

  it('SSE route resolves ~ in project path before spawning CLI', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("project.path.replace(/^~/, homedir())")
    expect(src).toContain('projectPath: resolvedProjectPath')
  })

  it('SSE route passes system prompt inline (not file) to spawnCliChatStream', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain('getPromptState(projectId)')
    // Context injection moved to message prefix — systemPrompt is now null
    expect(src).toContain('systemPrompt: null')
    // Should NOT use file-based approach for chat
    expect(src).not.toContain('writeSystemPromptFile')
  })

  it('SSE route supports dual response modes', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("req.body.responseMode === 'structured'")
    expect(src).toContain('responseMode,')
  })

  it('structured mode reads JSON schema as inline string', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("readFileSync(join(SERVER_DIR, 'services', 'projectChatSchema.json')")
    expect(src).toContain('jsonSchema: jsonSchemaStr')
  })

  it('structured mode reads from structuredOutput field', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain('result.structuredOutput')
  })

  it('sync-context endpoint exists', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("'/api/project-chat/:id/sync-context'")
    expect(src).toContain('getProjectContextRefresh')
  })

  it('post-apply-context endpoint exists', () => {
    const src = readFileSync(chatRoutePath, 'utf8')
    expect(src).toContain("'/api/project-chat/:id/post-apply-context'")
    expect(src).toContain('getPostApplyContext')
  })
})

describe('Phase D: frontend SSE streaming', () => {
  it('ProjectChat.tsx uses streamChatMessage instead of gateway', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('streamChatMessage')
    expect(src).not.toContain('gateway.onEvent')
    expect(src).not.toContain('patchSession')
    expect(src).not.toContain('useGatewayStatus')
  })

  it('ProjectChat.tsx has sync project context button', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('handleSyncContext')
    expect(src).toContain('getSyncContext')
    expect(src).toContain('Sync project context')
  })

  it('ProjectChat.tsx auto-syncs context after apply', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('getPostApplyContext')
    expect(src).toContain('pendingContextRef.current = ctx')
  })

  it('ProjectChat.tsx shows streaming text while Claude is responding', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('streamingText')
    expect(src).toContain('setStreamingText')
  })

  it('ProjectChat.tsx has message queue for concurrent sends', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('messageQueue')
    expect(src).toContain('Queued — will send when Dex finishes')
  })

  it('ProjectChat.tsx shows per-message cost and tokens', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('formatCost')
    expect(src).toContain('formatTokens')
  })

  it('ProjectChat.tsx shows cumulative session cost in header', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('sessionCost')
    expect(src).toContain('Cumulative session cost')
  })
})

describe('Phase D: StageSettingsDialog Claude-only model selector', () => {
  it('chat model dropdown shows only Claude models', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageSettingsDialog.tsx'), 'utf8')
    expect(src).toContain('claude-sonnet-4-6')
    expect(src).toContain('claude-opus-4-6')
    expect(src).toContain('claude-haiku-4-5')
    expect(src).toContain('Sonnet (default)')
  })

  it('no longer uses gatewayModels for chat model', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'StageSettingsDialog.tsx'), 'utf8')
    const chatModelSection = src.slice(src.indexOf('Chat Model'))
    const endOfSection = chatModelSection.indexOf('Priority chain note') || chatModelSection.indexOf('Per-stage')
    const chatSection = chatModelSection.slice(0, endOfSection > 0 ? endOfSection : 500)
    expect(chatSection).not.toContain('renderModelOptions(gatewayModels)')
  })
})

describe('Phase D: ProjectChatService types and API', () => {
  it('has CliOperation type', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(src).toContain('CliOperationType')
    expect(src).toContain('CliOperation')
  })

  it('has StreamEvent types', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(src).toContain('StreamTextEvent')
    expect(src).toContain('StreamDoneEvent')
    expect(src).toContain('StreamErrorEvent')
  })

  it('has streamChatMessage function', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(src).toContain('export function streamChatMessage(')
    expect(src).toContain('AbortController')
  })

  it('has getSyncContext and getPostApplyContext', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(src).toContain('export async function getSyncContext(')
    expect(src).toContain('export async function getPostApplyContext(')
  })

  it('session type has cli_session_id', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
    expect(src).toContain('cli_session_id: string | null')
  })
})

describe('Phase D: reorder operation handling', () => {
  it('SSE endpoint handles reorder operation and adds to task_changes canvas', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(src).toContain("op.op === 'reorder'")
    expect(src).toContain("section: 'task_changes'")
  })

  it('frontend flash logic handles reorder operation', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain("op.op === 'reorder'")
    expect(src).toContain("affected.add('task_changes')")
  })
})

describe('Phase D: auto-correction for rejected operations', () => {
  it('frontend auto-sends correction when needsRetry is true', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('event.needsRetry')
    expect(src).toContain('event.rejected')
    expect(src).toContain('Some operations were rejected')
    expect(src).toContain('Please review the task list above and retry with correct IDs')
  })

  it('auto-correction fetches sync context before retry', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('getSyncContext(projectId!).then(ctx')
  })
})

describe('Phase D: pending context indicator uses state (not just ref)', () => {
  it('hasPendingContext state drives the synced indicator', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('hasPendingContext')
    expect(src).toContain('setHasPendingContext')
    expect(src).not.toContain('{pendingContextRef.current && (')
  })
})

describe('Phase D: SSE result parser handles object and string results', () => {
  it('routes/projectChat.js handles both JSON string and object result from CLI', () => {
    const src = readFileSync(join(__dirname, '..', 'server', 'routes', 'projectChat.js'), 'utf8')
    expect(src).toContain("typeof result.result === 'object'")
    expect(src).toContain('JSON.parse(result.result)')
  })
})

describe('Phase D: model selector in Project Chat header', () => {
  it('ProjectChat.tsx has inline model selector dropdown', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('setChatModel')
    expect(src).toContain('Claude model for this chat')
    expect(src).toContain('Sonnet (default)')
    expect(src).toContain('claude-sonnet-4-6')
    expect(src).toContain('claude-opus-4-6')
    expect(src).toContain('claude-haiku-4-5')
  })
})

describe('Phase D: response mode toggle in Project Chat header', () => {
  it('ProjectChat.tsx has response mode selector', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('responseMode')
    expect(src).toContain('setResponseMode')
    expect(src).toContain("value=\"streaming\"")
    expect(src).toContain("value=\"structured\"")
  })

  it('ProjectChat defaults to structured response mode', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain("useState<ResponseMode>('structured')")
  })

  it('sendChatMessage passes responseMode to streamChatMessage', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'features', 'project', 'ProjectChatPage.tsx'), 'utf8')
    expect(src).toContain('responseMode,')
  })

  it('ProjectChatService.ts exports ResponseMode type', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'types', 'projectChat.ts'), 'utf8')
    expect(src).toContain("export type ResponseMode = 'streaming' | 'structured'")
  })

  it('streamChatMessage sends responseMode in request body', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'services', 'ProjectChatService.ts'), 'utf8')
    expect(src).toContain("responseMode: options.responseMode || 'structured'")
  })
})
