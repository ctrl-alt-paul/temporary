/**
 * Service for the Git Operations Dialog — fetches extended git details
 * and executes curated git actions on the PS repo.
 * @module services/GitDetailsService
 */
import { fetchJson } from './apiClient'
import type { GitDetails, GitActionName, GitActionResult } from '@/types/devops'

/** Fetch extended git details (commits, working tree, upstream info). */
export async function getGitDetails(): Promise<GitDetails> {
  return fetchJson<GitDetails>('/devops/self/git-details')
}

/** Execute a curated git action with optional parameters. */
export async function executeGitAction(
  action: GitActionName,
  opts?: { targetBranch?: string },
): Promise<GitActionResult> {
  return fetchJson<GitActionResult>('/devops/self/git-action', {
    method: 'POST',
    body: JSON.stringify({ action, ...opts }),
  })
}
