/**
 * @module dex/revertBackends/gitRevert
 * Compensating-action backend for recipes of type 'git_revert'. Uses existing
 * gitRevertTaskCommit + discardChanges from server/utils/git.js. Non-fatal on
 * conflicts — records the failure in the returned result; CEO decides cleanup.
 *
 * Spec: docs/dex/08e-revert-mechanisms.md §7.2
 */
import { gitRevertTaskCommit, discardChanges } from '../../../utils/git.js'
import { resolveProjectPath } from '../../fileBrowserService.js'
import * as projectService from '../../projectService.js'

/**
 * @param {Object} recipe
 * @param {string} recipe.project_id
 * @param {string} [recipe.commit_hash]     the commit to revert
 * @param {string} [recipe.previous_head]   fallback for discardChanges
 */
export async function apply(recipe, _ctx) {
  const project = projectService.getProject(recipe.project_id)
  if (!project?.path) return { ok: false, error: 'project_has_no_path' }
  const cwd = resolveProjectPath(project.path)
  if (!cwd) return { ok: false, error: 'project_path_unresolvable' }

  if (recipe.commit_hash) {
    const res = await gitRevertTaskCommit(recipe.project_id, recipe.commit_hash)
    if (!res.ok) {
      // Fall back to discardChanges if the revert produced a merge conflict
      if (recipe.previous_head) {
        await discardChanges(cwd, recipe.previous_head)
        return { ok: true, output: { fallback: 'discardChanges', baseline: recipe.previous_head } }
      }
      return { ok: false, error: res.error || 'git_revert_failed' }
    }
    return { ok: true, output: { revertedCommit: recipe.commit_hash } }
  }

  if (recipe.previous_head) {
    await discardChanges(cwd, recipe.previous_head)
    return { ok: true, output: { resetTo: recipe.previous_head } }
  }

  return { ok: false, error: 'recipe_missing_commit_hash_and_previous_head' }
}
