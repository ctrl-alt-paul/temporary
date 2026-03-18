/**
 * Prompts API — CRUD for prompts (server/data/prompts.json). Used by Prompts page and Chat.
 * Uses relative /api so Vite proxy (dev) or same-origin (prod) forwards to backend.
 */

import type { Prompt } from '@/types'

const API_BASE = '/api'

async function handleRes<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText)
  return data as T
}

export async function getPrompts(): Promise<{ prompts: Prompt[] }> {
  const res = await fetch(`${API_BASE}/prompts`)
  return handleRes(res)
}

export async function updatePrompt(id: string, payload: Partial<Pick<Prompt, 'title' | 'description' | 'body'>>): Promise<Prompt> {
  const res = await fetch(`${API_BASE}/prompts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return handleRes(res)
}

export async function addPrompt(payload: Pick<Prompt, 'title' | 'description' | 'body'>): Promise<Prompt> {
  const res = await fetch(`${API_BASE}/prompts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return handleRes(res)
}

export async function deletePrompt(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/prompts/${encodeURIComponent(id)}`, { method: 'DELETE' })
  await handleRes(res)
}
