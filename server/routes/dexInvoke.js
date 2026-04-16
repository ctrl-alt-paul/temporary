/**
 * Dex Invoke routes — the generic entry points an external caller (OC skill,
 * CLI agent, external script) uses to drive the Dex toolbelt uniformly.
 *
 *   POST /api/dex/invoke        — invoke any registered tool with body { tool, input, ctx? }
 *   GET  /api/dex/tools         — list all registered tools with descriptions + schemas
 *   GET  /api/dex/tools/:name   — detail for one tool
 *
 * This is what the project-studio OC skill targets. Manually calling the
 * underlying service endpoints bypasses the ledger/gate stack; everything
 * Dex does should flow through here.
 *
 * @module server/routes/dexInvoke
 */
import { invoke } from '../services/dex/toolbelt.js'
import { TOOLS_REGISTRY, findTool } from '../services/dex/toolRegistry/index.js'

/** Strip internal fields from a Tool before exposing over HTTP. */
function publicTool(t) {
  return {
    name: t.name,
    capability_group: t.capability_group,
    description: t.description,
    danger_zone: !!t.danger_zone,
    requires_approval_in: t.requires_approval_in || [],
    severity: t.severity || 'info',
  }
}

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  router.get('/api/dex/tools', (_req, res) => {
    const tools = TOOLS_REGISTRY.map(publicTool)
    // Also group by capability for easier discovery
    const by_group = {}
    for (const t of tools) {
      by_group[t.capability_group] = (by_group[t.capability_group] || [])
      by_group[t.capability_group].push(t)
    }
    res.json(200, { count: tools.length, groups: Object.keys(by_group).sort(), tools, by_group })
  })

  router.get('/api/dex/tools/:name', (req, res) => {
    const t = findTool(req.params.name)
    if (!t) return res.json(404, { error: 'tool_not_found', name: req.params.name })
    res.json(200, { tool: publicTool(t) })
  })

  router.post('/api/dex/invoke', async (req, res) => {
    const { tool, input, ctx } = req.body || {}
    if (!tool) return res.json(400, { error: 'tool name required' })
    const result = await invoke(tool, input || {}, {
      actor: ctx?.actor || 'dex',
      mode: ctx?.mode || 'manual',
      projectId: ctx?.project_id || ctx?.projectId || null,
      sessionId: ctx?.session_id || ctx?.sessionId || null,
      parentActionId: ctx?.parent_action_id || ctx?.parentActionId || null,
    })
    // Always 200 — the result payload carries ok/reason/error. Callers
    // branch on result.ok instead of HTTP status.
    res.json(200, result)
  })
}
