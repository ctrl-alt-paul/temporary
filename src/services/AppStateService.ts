/**
 * App state API — settings and chat last. Server-backed; no localStorage.
 * Uses relative /api so Vite proxy (dev) or same-origin (prod) forwards to backend.
 */

import type { AppState } from '@/types'

const API_BASE = '/api'

async function handleRes<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText)
  return data as T
}

export async function getAppState(): Promise<AppState> {
  const res = await fetch(`${API_BASE}/app-state`)
  return handleRes(res)
}

export async function putAppState(partial: Partial<AppState>): Promise<AppState> {
  const res = await fetch(`${API_BASE}/app-state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial),
  })
  return handleRes(res)
}
