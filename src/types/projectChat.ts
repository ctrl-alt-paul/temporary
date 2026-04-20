/**
 * Project Chat types — section definitions, session interfaces, stream events,
 * canvas state, and apply result types for the project chat feature.
 * @module types/projectChat
 */

// ─── Sections ──────────────────────────────────────────────────────────

export type ProjectChatSection =
  | 'proposed_tasks' | 'task_changes' | 'removals'
  | 'brief_changes' | 'decisions' | 'questions'

export const CANVAS_SECTIONS: ProjectChatSection[] = [
  'proposed_tasks', 'task_changes', 'removals',
  'brief_changes', 'decisions', 'questions',
]

export const SECTION_LABELS: Record<ProjectChatSection, string> = {
  proposed_tasks: 'Proposed Tasks',
  task_changes: 'Task Changes',
  removals: 'Removals',
  brief_changes: 'Brief Changes',
  decisions: 'Decisions',
  questions: 'Questions',
}

// Sections that produce actionable changes on Apply
export const ACTIONABLE_SECTIONS: ProjectChatSection[] = [
  'proposed_tasks', 'task_changes', 'removals', 'brief_changes',
]

// ─── Sessions ──────────────────────────────────────────────────────────

export interface ProjectChatSession {
  id: string
  project_id: string
  title: string | null
  summary: string | null
  status: 'active' | 'archived'
  model_used: string | null
  cli_session_id: string | null
  session_type: string
  task_id: string | null
  review_type: string | null
  created_at: string
  updated_at: string
}

// ─── CLI Operations ────────────────────────────────────────────────────

export type CliOperationType = 'add_task' | 'remove_task' | 'edit_task' | 'reorder' | 'add_decision' | 'add_question' | 'brief_change'

export interface CliOperation {
  op: CliOperationType
  task_id?: string
  title?: string
  description?: string
  stage?: string
  priority?: string
  sort_order?: number
  updates?: Record<string, string>
  reason?: string
  content?: string
}

// ─── Stream Events ─────────────────────────────────────────────────────

export interface StreamTextEvent { type: 'text'; text: string }
export interface StreamToolEvent { type: 'tool'; tool: string; input: string }
export interface StreamDoneEvent {
  type: 'done'
  reply: string
  operations: CliOperation[]
  rejected: Array<{ op: CliOperation; reason: string }>
  needsRetry: boolean
  usage: Record<string, number>
  cost: number | null
  sessionId: string | null
}
export interface StreamErrorEvent { type: 'error'; message: string }

export type StreamEvent = StreamTextEvent | StreamToolEvent | StreamDoneEvent | StreamErrorEvent

// ─── Messages & Canvas ─────────────────────────────────────────────────

export interface ProjectChatMessage {
  id: string
  project_id: string
  session_id: string | null
  role: 'user' | 'assistant'
  content: string
  created_at: string
  meta_json: string | null
}

export interface ProjectCanvasItem {
  id: string
  project_id: string
  section: ProjectChatSection
  content: string
  sort_order: number
  source_message_id: string | null
  created_at: string
  updated_at: string
  applied_at: string | null
}

export interface ProjectCanvasState {
  sections: Record<ProjectChatSection, ProjectCanvasItem[]>
  actionableCount: number
  totalItems: number
  appliedItems: ProjectCanvasItem[]
}

export interface ProjectChatExtraction {
  section: ProjectChatSection
  action: 'add' | 'update' | 'remove'
  content: string
  sourceMessageId?: string | null
}

// ─── Apply Results ─────────────────────────────────────────────────────

/** Queued task edits applied from canvas task_changes (edit_task / reorder ops) */
export type TaskModifiedApplyEntry =
  | { content: string; id: string; type: 'edit'; updates: Record<string, unknown> }
  | { content: string; id: string; type: 'reorder'; sort_order: number }

export interface ApplyResult {
  tasksCreated: Array<{ id: string; title: string; stage: string }>
  tasksModified: Array<TaskModifiedApplyEntry | { content: string }>
  tasksRemoved: Array<{ id?: string; title?: string; content?: string; deleted?: boolean; reason?: string }>
  briefChanges: Array<{ content: string }>
  briefVersion?: { id: string; version: number }
  warnings: string[]
  stageRegressed: boolean
  newStage: string | null
}

// ─── Brief Versioning ──────────────────────────────────────────────────

export interface BriefVersion {
  id: string
  idea_id: string | null
  project_id: string | null
  version: number
  status: string
  content_json: string
  created_at: string
  approved_at: string | null
  approved_by: string | null
}

// ─── Analysis ──────────────────────────────────────────────────────────

export interface AnalysisResult {
  result: string
  cached: boolean
  cost_usd: number | null
  timedOut: boolean
}

// ─── Chat Model ────────────────────────────────────────────────────────

export interface ChatModelInfo {
  chat_model: string | null
  default_model: string | null
}

export interface ReviewModelInfo {
  review_model: string | null
  default_model: string | null
}

/** Response mode — controls streaming vs structured output */
export type ResponseMode = 'streaming' | 'structured'
