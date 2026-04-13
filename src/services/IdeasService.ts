/**
 * Ideas Lab frontend service — API calls for ideas, canvas, and briefs.
 */

import { fetchJson } from './apiClient'

// ─── Types ─────────────────────────────────────────────────────────────────

export interface Idea {
  id: string
  name: string
  status: 'exploring' | 'draft' | 'briefed' | 'approved' | 'shelved' | 'killed'
  summary: string | null
  project_id: string | null
  chat_engine: string | null
  chat_model: string | null
  cli_session_id: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
  canvas_count?: number
  sections_filled?: number
}

export interface IdeaMessage {
  id: string
  idea_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
  meta_json: string | null
}

export interface CanvasItem {
  id: string
  idea_id: string
  section: CanvasSection
  content: string
  sort_order: number
  priority: string | null
  severity: string | null
  blocking: number
  rationale: string | null
  source_message_id: string | null
  created_at: string
  updated_at: string
}

export type CanvasSection =
  | 'name'
  | 'description' | 'problem' | 'users' | 'features' | 'design' | 'tech' | 'scale'
  | 'monetisation' | 'competitive'
  | 'constraints' | 'risks' | 'metrics' | 'decisions' | 'questions'

export const CANVAS_SECTIONS: CanvasSection[] = [
  'name', 'description', 'problem', 'users', 'features', 'design', 'tech', 'scale',
  'monetisation', 'competitive', 'constraints', 'risks', 'metrics', 'decisions', 'questions',
]

export const SECTION_LABELS: Record<CanvasSection, string> = {
  name: 'Project Name',
  description: 'Description',
  problem: 'Problem',
  users: 'Target Users',
  features: 'Core Features',
  design: 'Design & UX',
  tech: 'Tech Stack',
  scale: 'Scale & Architecture',
  monetisation: 'Monetisation',
  competitive: 'Competitive Landscape',
  constraints: 'Constraints',
  risks: 'Risks',
  metrics: 'Success Metrics',
  decisions: 'Decisions',
  questions: 'Open Questions',
}

export const STATUS_LABELS: Record<string, { label: string; emoji: string }> = {
  exploring: { label: 'Exploring', emoji: '💭' },
  draft: { label: 'Draft', emoji: '📝' },
  briefed: { label: 'Briefed', emoji: '📋' },
  approved: { label: 'Approved', emoji: '✅' },
  shelved: { label: 'Shelved', emoji: '🗄️' },
  killed: { label: 'Killed', emoji: '❌' },
}

export interface CanvasState {
  sections: Record<CanvasSection, CanvasItem[]>
  completionPct: number
  filledSections: number
  totalSections: number
}

export interface Extraction {
  section: CanvasSection
  action: 'add' | 'update' | 'remove'
  content: string
  id?: string | null
  match?: string | null
  priority?: string | null
  severity?: string | null
  blocking?: boolean
  rationale?: string | null
  sourceMessageId?: string | null
}

export interface Brief {
  id: string
  idea_id: string
  version: number
  status: string
  content: Record<string, unknown>
  created_at: string
  approved_at: string | null
}

// ─── API ───────────────────────────────────────────────────────────────────

export async function listIdeas(): Promise<Idea[]> {
  const data = await fetchJson('/ideas')
  return data.ideas
}

export async function createIdea(name: string): Promise<Idea> {
  const data = await fetchJson('/ideas', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
  return data.idea
}

export async function getIdea(id: string): Promise<{ idea: Idea; messages: IdeaMessage[]; canvas: CanvasState; brief?: Brief | null }> {
  return fetchJson(`/ideas/${id}`)
}

export async function updateIdea(id: string, updates: Partial<Pick<Idea, 'name' | 'status' | 'summary'>>): Promise<Idea> {
  const data = await fetchJson(`/ideas/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.idea
}

export async function deleteIdea(id: string): Promise<void> {
  await fetchJson(`/ideas/${id}`, { method: 'DELETE' })
}

export async function duplicateIdea(id: string): Promise<Idea> {
  const data = await fetchJson(`/ideas/${id}/duplicate`, { method: 'POST' })
  return data.idea
}

export async function getMessages(ideaId: string): Promise<IdeaMessage[]> {
  const data = await fetchJson(`/ideas/${ideaId}/messages`)
  return data.messages
}

export async function addMessage(ideaId: string, role: 'user' | 'assistant', content: string, meta?: unknown): Promise<IdeaMessage> {
  const data = await fetchJson(`/ideas/${ideaId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ role, content, meta }),
  })
  return data.message
}

export async function getCanvasState(ideaId: string): Promise<CanvasState> {
  const data = await fetchJson(`/ideas/${ideaId}/canvas`)
  return data.canvas
}

export async function addCanvasItem(ideaId: string, item: {
  section: CanvasSection
  content: string
  priority?: string
  severity?: string
  blocking?: boolean
  rationale?: string
  sourceMessageId?: string
}): Promise<CanvasItem> {
  const data = await fetchJson(`/ideas/${ideaId}/canvas`, {
    method: 'POST',
    body: JSON.stringify(item),
  })
  return data.item
}

export async function updateCanvasItem(ideaId: string, itemId: string, updates: Partial<CanvasItem>): Promise<CanvasItem> {
  const data = await fetchJson(`/ideas/${ideaId}/canvas/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  })
  return data.item
}

export async function deleteCanvasItem(ideaId: string, itemId: string): Promise<void> {
  await fetchJson(`/ideas/${ideaId}/canvas/${itemId}`, { method: 'DELETE' })
}

export async function getPromptState(ideaId: string): Promise<{ systemPrompt: string; canvasText: string }> {
  return fetchJson(`/ideas/${ideaId}/prompt-state`)
}

export async function parseExtractions(content: string, sourceMessageId?: string): Promise<{ displayText: string; extractions: Extraction[] }> {
  return fetchJson('/ideas/parse-extractions', {
    method: 'POST',
    body: JSON.stringify({ content, sourceMessageId }),
  })
}

export async function generateBrief(ideaId: string): Promise<Brief> {
  const data = await fetchJson(`/ideas/${ideaId}/brief`, { method: 'POST' })
  return data.brief
}

export async function getBrief(briefId: string): Promise<Brief> {
  const data = await fetchJson(`/briefs/${briefId}`)
  return data.brief
}

export async function approveBrief(briefId: string): Promise<{ brief: Brief; projectId: string }> {
  const data = await fetchJson(`/briefs/${briefId}/approve`, { method: 'POST' })
  return { brief: data.brief, projectId: data.projectId }
}

export async function retractBrief(briefId: string): Promise<void> {
  await fetchJson(`/briefs/${briefId}/retract`, { method: 'POST' })
}
