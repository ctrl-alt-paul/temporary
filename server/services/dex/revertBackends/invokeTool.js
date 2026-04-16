/**
 * @module dex/revertBackends/invokeTool
 * Compensating-action backend for recipes of type 'invoke_tool'. Dispatches
 * the named tool through the toolbelt with _bypass_gates so the revert
 * itself isn't re-gated against danger-zone/budget (the original gate
 * decision already happened).
 *
 * Spec: docs/dex/08e-revert-mechanisms.md §7.1
 */

export async function apply(recipe, ctx) {
  const { invoke } = await import('../toolbelt.js')
  const res = await invoke(recipe.tool, recipe.input || {}, {
    actor: ctx.actor || 'ceo',
    parentActionId: ctx.revertParentId || null,
    sessionId: ctx.sessionId || null,
    projectId: ctx.projectId || null,
    mode: 'manual',
    _bypass_gates: true,
  })
  if (!res.ok) {
    return { ok: false, error: res.error || 'invoke_tool_failed', reason: res.reason, actionId: res.actionId }
  }
  return { ok: true, actionId: res.actionId, output: res.output }
}
