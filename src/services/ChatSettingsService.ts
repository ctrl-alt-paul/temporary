/**
 * Chat surface settings service — per-surface context injection settings.
 * Used by Ideas Lab and Project Chat settings dialogs.
 */
import { fetchJson } from './apiClient'

export interface ChatSurfaceSettings {
  threshold_hours: number
  turn_refresh_count: number
}

/**
 * Get chat settings for an Ideas Lab idea.
 * @param ideaId - The idea ID
 */
export async function getIdeasChatSettings(ideaId: string): Promise<ChatSurfaceSettings> {
  return fetchJson(`/ideas/${ideaId}/chat-settings`)
}

/**
 * Update chat settings for an Ideas Lab idea.
 * @param ideaId - The idea ID
 * @param updates - Partial settings to update
 */
export async function updateIdeasChatSettings(ideaId: string, updates: Partial<ChatSurfaceSettings>): Promise<ChatSurfaceSettings> {
  return fetchJson(`/ideas/${ideaId}/chat-settings`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  })
}

/**
 * Get chat settings for a Project Chat surface.
 * @param projectId - The project ID
 */
export async function getProjectChatSettings(projectId: string): Promise<ChatSurfaceSettings> {
  return fetchJson(`/project-chat/${projectId}/chat-settings`)
}

/**
 * Update chat settings for a Project Chat surface.
 * @param projectId - The project ID
 * @param updates - Partial settings to update
 */
export async function updateProjectChatSettings(projectId: string, updates: Partial<ChatSurfaceSettings>): Promise<ChatSurfaceSettings> {
  return fetchJson(`/project-chat/${projectId}/chat-settings`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  })
}
