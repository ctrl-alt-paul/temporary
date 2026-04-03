// Shared API client — single fetchJson helper used by all service modules.

export const API_BASE = '/api'

/** Generic fetch helper with JSON parsing and error handling. */
export async function fetchJson<T = any>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }))
    throw new Error(err.error || `HTTP ${res.status}`)
  }
  return res.json()
}
