/**
 * DevOpsService — API functions for the DevOps page.
 * @module services/DevOpsService
 */
import type { DevOpsProject } from '@/types/devops'

/** Fetch all DevOps projects with their service state and git status. */
export async function fetchProjects(): Promise<{ projects: DevOpsProject[] }> {
  const res = await fetch('/api/devops/projects')
  if (!res.ok) throw new Error('Failed to load projects')
  return res.json()
}

/** Fetch service logs for a specific project. */
export async function fetchProjectLogs(id: string): Promise<{ logs: string }> {
  const res = await fetch(`/api/devops/projects/${id}/logs`)
  if (!res.ok) throw new Error('Failed to load logs')
  return res.json()
}

/** Perform a service action (start/stop/restart) on a project. */
export async function serviceAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<{ ok: boolean; state: string }> {
  const res = await fetch(`/api/devops/projects/${id}/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  if (!res.ok) {
    const data: { error?: string } = await res.json().catch(() => ({}))
    throw new Error(data.error || 'Action failed')
  }
  return res.json()
}

/** Toggle auto-start for a project's service. */
export async function toggleAutoStart(id: string, enabled: boolean): Promise<{ ok: boolean; autoStart: boolean }> {
  const res = await fetch(`/api/devops/projects/${id}/auto-start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) {
    const data: { error?: string } = await res.json().catch(() => ({}))
    throw new Error(data.error || 'Failed to toggle auto-start')
  }
  return res.json()
}

/** Fetch the file tree for a project (used for static preview). */
export async function fetchFileTree(projectId: string): Promise<any> {
  const res = await fetch(`/api/pipeline/projects/${projectId}/files`)
  if (!res.ok) return null
  const data = await res.json()
  return data.tree
}
