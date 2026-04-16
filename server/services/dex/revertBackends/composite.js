/**
 * @module dex/revertBackends/composite
 * Compensating-action backend for recipes of type 'composite' — walks a
 * list of sub-steps in order, stops and surfaces the first failure.
 * Each sub-step is itself a compensating action (invoke_tool / git_revert /
 * os_file_write / nested composite).
 *
 * Spec: docs/dex/08e-revert-mechanisms.md §2 (step 5 — composite branch)
 */

export async function apply(recipe, ctx) {
  if (!Array.isArray(recipe.steps)) {
    return { ok: false, error: 'composite_recipe_requires_steps_array' }
  }

  const { dispatch } = await import('../revert.js')
  const results = []
  for (const [i, step] of recipe.steps.entries()) {
    const r = await dispatch(step, ctx)
    results.push({ index: i, type: step.type, ok: r.ok, error: r.error })
    if (!r.ok) return { ok: false, error: `composite_step_${i}_failed: ${r.error}`, results }
  }
  return { ok: true, output: { steps: results } }
}
