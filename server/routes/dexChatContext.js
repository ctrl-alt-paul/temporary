/**
 * Dex HQ chat context endpoint — assembles the context prefix for OC Gateway
 * messages. Returns persona prompt + project context + memory + recent activity
 * as a single string to prepend before the user's message.
 *
 * Called by the frontend before gatewaySend() so the OC agent has full context.
 * Mirrors the context injection in dexChat.js (CLI path) but as a GET endpoint.
 *
 * @module server/routes/dexChatContext
 */
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import * as settingsService from '../services/dex/settingsService.js'
import * as memoryService from '../services/dex/memoryService.js'
import * as readTools from '../services/dex/readTools.js'
import * as sessionService from '../services/dex/sessionService.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  /**
   * GET /api/dex/chat/context?sessionId=...
   * Returns { context: string } — the assembled prefix to prepend to user messages.
   */
  router.get('/api/dex/chat/context', (req, res) => {
    const { sessionId } = req.query
    if (!sessionId) return res.json(400, { error: 'sessionId required' })

    const session = sessionService.getSession(sessionId)
    if (!session) return res.json(404, { error: 'session_not_found' })

    const parts = []

    // 1. Persona prompt
    const persona = settingsService.get('persona_prompt', null)
    if (persona) parts.push(persona)

    // 2. Project scoping — if this is a project session, inject project snapshot
    if (session.project_id) {
      try {
        const proj = readTools.readProject(session.project_id)
        if (proj) {
          parts.push(`--- Current Project ---`)
          parts.push(`Project: ${proj.name} (id: ${proj.id})`)
          parts.push(`Stage: ${proj.stage}, Mode: ${proj.dex_autonomy_mode || 'manual'}`)
          if (proj.path) parts.push(`Path: ${proj.path}`)
        }

        // Project snapshot for rich context
        const snapshot = readTools.readProjectSnapshot(session.project_id)
        if (snapshot) {
          const taskSummary = snapshot.tasks_by_status
            ? Object.entries(snapshot.tasks_by_status).map(([s, n]) => `${n} ${s}`).join(', ')
            : 'no tasks'
          parts.push(`Tasks: ${taskSummary}`)
          if (snapshot.pipeline_status) parts.push(`Pipeline: ${snapshot.pipeline_status}`)
          if (snapshot.total_cost != null) parts.push(`Cost so far: $${snapshot.total_cost.toFixed(2)}`)
          if (snapshot.pending_gate) parts.push(`Pending gate: ${snapshot.pending_gate}`)
        }
        // Flag broken state so Dex can act on it
        const resolvedPath = proj?.path?.replace(/^~/, homedir()) || ''
        if (resolvedPath && !existsSync(resolvedPath)) {
          parts.push(`⚠️ PROJECT DIRECTORY MISSING: ${resolvedPath} — use scaffold_project tool to create it`)
        }
        const stageTasks = snapshot?.tasks_by_status
        const hasTasks = stageTasks && Object.values(stageTasks).some(n => Number(n) > 0)
        if (!hasTasks) {
          parts.push(`⚠️ NO TASKS for current stage (${proj?.stage}). If brief exists, use scaffold_project to create the spec task, or generate_tasks to create tasks from the brief.`)
        }
      } catch { /* project read failed — non-fatal */ }

      // Project memory
      try {
        const projectNotes = memoryService.listProjectNotes({ project_id: session.project_id, limit: 5 })
        if (projectNotes.length > 0) {
          parts.push(`--- Project Memory ---`)
          parts.push(projectNotes.map(n => n.body).join('\n'))
        }
      } catch { /* */ }
    }

    // 3. Global memory
    try {
      const globalNotes = memoryService.listGlobalNotes({ limit: 5 })
      if (globalNotes.length > 0) {
        parts.push(`--- Global Memory ---`)
        parts.push(globalNotes.map(n => n.body).join('\n'))
      }
    } catch { /* */ }

    // 4. Session summary (if previously summarised)
    if (session.summary) {
      parts.push(`--- Session Summary ---`)
      parts.push(session.summary)
    }

    // 5. Recent activity (last 24h, condensed)
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const activity = readTools.readActivity({ since, limit: 10 })
      const items = Array.isArray(activity) ? activity : (activity?.items ?? [])
      if (items.length > 0) {
        parts.push(`--- Recent Activity (last 24h) ---`)
        const lines = items.slice(0, 8).map(a =>
          `${a.actor || 'system'}: ${a.message || a.tool_name || a.event_type}`
        )
        parts.push(lines.join('\n'))
      }
    } catch { /* */ }

    // 6. Instruction footer
    parts.push(`---`)
    parts.push(`You are Dex. The CEO is talking to you in Dex HQ.${session.project_id ? ' This session is scoped to the project above — read its snapshot before answering if relevant.' : ' This is the Global session — cross-project scope.'} Use /api/dex/read/* for state and /api/dex/invoke for actions. Always check project snapshot before answering "how is X doing?".`)

    res.json(200, { context: parts.join('\n\n') })
  })
}
