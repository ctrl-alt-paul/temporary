/**
 * Dex authority + per-project scheduling service — typed wrappers for
 * /api/dex/authority-rules and /api/projects/:id/scheduling. Drives the
 * Dex HQ Projects tab.
 * Spec: docs/dex/phase-e/01-authority-model.md §2,
 *       docs/dex/phase-e/slice-02-ui-visibility.md §5.
 * @module services/DexAuthorityService
 */
import { fetchJson } from '@/services/apiClient'

export type AuthorityResolution = 'auto' | 'escalate' | 'block' | 'log_only'
export type AuthorityScope = 'global' | 'project' | 'role'

export interface AuthorityRule {
  id: string
  scope: AuthorityScope
  project_id: string | null
  role: string | null
  action: string
  condition_json: string | null
  resolution: AuthorityResolution
  rationale: string | null
  created_by: string
  updated_at: string
}

export interface ProjectScheduling {
  reschedule_buffer_min: number
  max_reschedule_attempts: number
  scheduling_slot_min: number | null
}

/** List authority rules. When projectId is supplied, project-scoped rules are filtered to that project (globals + role rules always included). */
export async function listAuthorityRules(projectId?: string | null): Promise<{ rules: AuthorityRule[] }> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
  return fetchJson(`/dex/authority-rules${qs}`)
}

/** Idempotent upsert on composite (scope, project_id, role, action). */
export async function upsertAuthorityRule(input: {
  scope: AuthorityScope
  project_id?: string | null
  role?: string | null
  action: string
  resolution: AuthorityResolution
  rationale?: string | null
}): Promise<{ rule: AuthorityRule }> {
  return fetchJson('/dex/authority-rules', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

/** Remove a rule by id. 404 if unknown. */
export async function deleteAuthorityRule(id: string): Promise<void> {
  await fetchJson(`/dex/authority-rules/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** Patch one or more of the three per-project scheduling knobs. */
export async function updateProjectScheduling(
  projectId: string,
  patch: Partial<ProjectScheduling>,
): Promise<{ scheduling: ProjectScheduling }> {
  return fetchJson(`/projects/${encodeURIComponent(projectId)}/scheduling`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
}
