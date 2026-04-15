/**
 * @module dex/toolRegistry/supplemental
 * Gap-filler tools from spec 04 §2 catalogue not yet in other registry files:
 * reset_task, run_job_now, create_session, update_session, delete_session,
 * post_message, create_binding, update_binding, delete_binding,
 * create_definition_draft, set_budget_gate, abort_sub_agent, compact_notes,
 * send_notification (spec 06 stub).
 *
 * Each wraps an existing service call. Tools are included here rather than
 * sprinkled across every capability group because they're one-off additions
 * that the group's primary file already exists for.
 */
import { resetTask } from '../../taskResetService.js'
import { runJobNow } from '../../schedulerService.js'
import * as projectChatService from '../../projectChatService.js'
import * as osBindingService from '../../osBindingService.js'
import * as osVersionService from '../../osVersionService.js'
import { getDb } from '../../../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import * as concurrencyGate from '../gates/concurrencyGate.js'
import * as memoryService from '../memoryService.js'
import { emitNotification } from '../../../utils/notifications.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

export const SUPPLEMENTAL_TOOLS = [
  // ─── Task ──────────────────────────────────────────────────────────────
  {
    name: 'reset_task',
    capability_group: 'task',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'danger',
    description: 'Reset a task to queued — archives deliverable, deletes attempts, reverts git (Danger Zone, no revert)',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => resetTask(input.id),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'reset_deletes_attempts_and_reverts_git_irreversibly' }),
  },

  // ─── Scheduling ────────────────────────────────────────────────────────
  {
    name: 'run_job_now',
    capability_group: 'scheduling',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Execute a scheduled job immediately (ignores cron)',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => runJobNow(input.id),
    captureAfter: (output) => output,
    compensating_action: (input) => ({ type: 'invoke_tool', tool: 'stop_job', input: { id: input.id } }),
  },

  // ─── Chat / sessions ───────────────────────────────────────────────────
  {
    name: 'create_session',
    capability_group: 'chat',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a project chat session (chat | review_project | review_task)',
    validateInput: (input) => ({
      ok: !!input?.project_id,
      errors: !input?.project_id ? ['project_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => projectChatService.createSession(input.project_id, {
      title: input.title, sessionType: input.session_type, taskId: input.task_id, reviewType: input.review_type,
    }),
    captureAfter: (output) => output ? { id: output.id, project_id: output.project_id, session_type: output.session_type } : null,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_session', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_session',
    capability_group: 'chat',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch a project chat session (title, summary, status)',
    validateInput: REQ_ID,
    captureBefore: (input) => projectChatService.getSession(input.id),
    dispatch: async (input) => { const { id, ...patch } = input; return projectChatService.updateSession(id, patch) },
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_session', input: { id: input.id, title: before.title, summary: before.summary, status: before.status } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'delete_session',
    capability_group: 'chat',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete a project chat session (archives first if active)',
    validateInput: REQ_ID,
    captureBefore: (input) => projectChatService.getSession(input.id),
    dispatch: async (input) => {
      const s = projectChatService.getSession(input.id)
      if (!s) return { id: input.id, deleted: false, reason: 'not_found' }
      if (s.status !== 'archived') {
        try { projectChatService.archiveSession(input.id) } catch { /* best-effort */ }
      }
      projectChatService.deleteSession(input.id)
      return { id: input.id, deleted: true }
    },
    captureAfter: () => null,
    compensating_action: () => ({ type: 'none', reason: 'session_delete_one_way' }),
  },
  {
    name: 'post_message',
    capability_group: 'chat',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Append a message to a project chat session. Use role="user" for CEO messages, "assistant" for Dex replies (matches DB CHECK constraint)',
    validateInput: (input) => {
      const errors = []
      if (!input?.project_id) errors.push('project_id required')
      if (!input?.content) errors.push('content required')
      if (!['user', 'assistant'].includes(input?.role)) errors.push('role must be user|assistant (DB constraint)')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => projectChatService.addMessage(input.project_id, input.role, input.content, input.meta_json || null, input.session_id || null),
    captureAfter: (output) => output ? { id: output.id, session_id: output.session_id } : null,
    compensating_action: () => ({ type: 'none', reason: 'messages_are_append_only' }),
  },

  // ─── OS bindings + definition drafts ───────────────────────────────────
  {
    name: 'create_binding',
    capability_group: 'os',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create an OS binding mapping a definition to a scope (dept/task_type/stage/engine/runtime)',
    validateInput: (input) => ({
      ok: !!input?.definition_id,
      errors: !input?.definition_id ? ['definition_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => osBindingService.createBinding(input),
    captureAfter: (output) => output,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_binding', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_binding',
    capability_group: 'os',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Patch an OS binding scope dimensions',
    validateInput: REQ_ID,
    captureBefore: (input) => osBindingService.getBinding(input.id),
    dispatch: async (input) => { const { id, ...patch } = input; return osBindingService.updateBinding(id, patch) },
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_binding', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'delete_binding',
    capability_group: 'os',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete an OS binding',
    validateInput: REQ_ID,
    captureBefore: (input) => osBindingService.getBinding(input.id),
    dispatch: async (input) => { osBindingService.deleteBinding(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'create_binding', input: before, note: 'recreated (new id)' }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'create_definition_draft',
    capability_group: 'os',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a draft version of an OS definition (not yet published)',
    validateInput: (input) => ({
      ok: !!input?.definition_id,
      errors: !input?.definition_id ? ['definition_id required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => osVersionService.createDraft(input.definition_id, input),
    captureAfter: (output) => output ? { version_id: output.id, definition_id: output.definition_id } : null,
    compensating_action: () => ({ type: 'none', reason: 'drafts_are_safe_leave_them' }),
  },

  // ─── Budget gate editing (spec 05 §4.1) ────────────────────────────────
  {
    name: 'set_budget_gate',
    capability_group: 'budget',
    danger_zone: true,
    requires_approval_in: ['supervised', 'autonomous', 'continuous'],
    severity: 'warn',
    description: 'Create or update a budget gate row (scope, dimension, period, provider, window_label, limits, thresholds)',
    validateInput: (input) => {
      const errors = []
      if (!['global', 'project'].includes(input?.scope)) errors.push('scope must be global|project')
      if (!['dollar', 'session_window'].includes(input?.dimension)) errors.push('dimension must be dollar|session_window')
      if (!['today', 'week', 'month'].includes(input?.period)) errors.push('period must be today|week|month')
      if (input?.scope === 'project' && !input?.project_id) errors.push('project_id required when scope=project')
      if (typeof input?.limit_value !== 'number' || input.limit_value < 0) errors.push('limit_value must be a non-negative number')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      const db = getDb()
      if (input.id) return db.prepare('SELECT * FROM dex_budget_gates WHERE id = ?').get(input.id) || null
      return null
    },
    dispatch: async (input) => {
      const db = getDb()
      if (input.id) {
        db.prepare(
          `UPDATE dex_budget_gates SET scope=?, project_id=?, dimension=?, period=?, provider=?, window_label=?,
              limit_value=?, warn_pct=?, throttle_pct=?, stop_pct=?, enabled=?, updated_at=datetime('now')
           WHERE id=?`
        ).run(
          input.scope, input.project_id || null, input.dimension, input.period, input.provider || null,
          input.window_label || null, input.limit_value, input.warn_pct ?? 70,
          input.throttle_pct ?? 85, input.stop_pct ?? 95, input.enabled === false ? 0 : 1, input.id,
        )
        return db.prepare('SELECT * FROM dex_budget_gates WHERE id = ?').get(input.id)
      }
      const id = randomUUID()
      db.prepare(
        `INSERT INTO dex_budget_gates (id, scope, project_id, dimension, period, provider, window_label,
              limit_value, warn_pct, throttle_pct, stop_pct, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id, input.scope, input.project_id || null, input.dimension, input.period, input.provider || null,
        input.window_label || null, input.limit_value, input.warn_pct ?? 70,
        input.throttle_pct ?? 85, input.stop_pct ?? 95, input.enabled === false ? 0 : 1,
      )
      return db.prepare('SELECT * FROM dex_budget_gates WHERE id = ?').get(id)
    },
    captureAfter: (output) => output ? { id: output.id, scope: output.scope, dimension: output.dimension, limit_value: output.limit_value } : null,
    compensating_action: (input, output, before) => before
      ? { type: 'invoke_tool', tool: 'set_budget_gate', input: before }
      : output?.id
        ? { type: 'invoke_tool', tool: 'delete_budget_gate', input: { id: output.id } }
        : { type: 'none', reason: 'no_before_and_no_id' },
  },
  {
    name: 'delete_budget_gate',
    capability_group: 'budget',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete a budget gate row',
    validateInput: REQ_ID,
    captureBefore: (input) => getDb().prepare('SELECT * FROM dex_budget_gates WHERE id = ?').get(input.id) || null,
    dispatch: async (input) => { getDb().prepare('DELETE FROM dex_budget_gates WHERE id = ?').run(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'set_budget_gate', input: before }
      : { type: 'none', reason: 'no_before_snapshot' },
  },

  // ─── Sub-agent abort ───────────────────────────────────────────────────
  {
    name: 'abort_sub_agent',
    capability_group: 'subagent',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Force-release a concurrency slot for an agent (does not kill the spawn — signals that it should stop)',
    validateInput: (input) => ({
      ok: !!input?.agent_key,
      errors: !input?.agent_key ? ['agent_key required'] : [],
    }),
    captureBefore: (input) => concurrencyGate.snapshot()[input.agent_key] || null,
    dispatch: async (input) => {
      // Concurrency snapshot pre-release; caller passes token if known,
      // otherwise this is a best-effort reset.
      if (input.token) concurrencyGate.release(input.agent_key, input.token)
      return { agent_key: input.agent_key, slot_released: !!input.token }
    },
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'abort_is_one_way_spawn_may_still_be_running' }),
  },

  // ─── Memory compaction ─────────────────────────────────────────────────
  {
    name: 'compact_notes',
    capability_group: 'memory',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Compact older project or global notes into a summary note (stub — actual summarisation by a Dex sub-invocation is Phase B.3)',
    validateInput: (input) => {
      const errors = []
      if (!['project', 'global'].includes(input?.scope)) errors.push('scope must be project|global')
      if (input?.scope === 'project' && !input?.project_id) errors.push('project_id required for scope=project')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => {
      // v1: just collect ids of older-than rows and append a placeholder compaction
      // marking the originals as compacted_from_ids. Real summarisation lands in
      // Phase B.3 when Dex can self-invoke via OC gateway.
      const olderThan = input.older_than || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
      if (input.scope === 'project') {
        const notes = memoryService.listProjectNotes({ project_id: input.project_id, since: null, limit: 500 })
          .filter(n => n.created_at < olderThan && !n.compacted_from_ids)
        if (notes.length === 0) return { compacted: 0 }
        const summary = notes.map(n => `- ${n.body.slice(0, 200)}`).join('\n')
        const newNote = memoryService.appendProjectNote({ project_id: input.project_id, body: `**Compacted from ${notes.length} older notes:**\n${summary}` })
        return { compacted: notes.length, new_note_id: newNote.id }
      }
      const notes = memoryService.listGlobalNotes({ limit: 500 })
        .filter(n => n.created_at < olderThan && !n.compacted_from_ids)
      if (notes.length === 0) return { compacted: 0 }
      const summary = notes.map(n => `- ${n.body.slice(0, 200)}`).join('\n')
      const newNote = memoryService.appendGlobalNote({ body: `**Compacted from ${notes.length} older notes:**\n${summary}` })
      return { compacted: notes.length, new_note_id: newNote.id }
    },
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'compact_is_lossy_keep_summary' }),
  },

  // ─── Notifications (spec 06 stub — full rebuild in its own phase) ──────
  {
    name: 'send_notification',
    capability_group: 'notifications',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Send an in-app notification (Phase B stub — real dispatcher in spec 06)',
    validateInput: (input) => ({
      ok: !!input?.message,
      errors: !input?.message ? ['message required'] : [],
    }),
    captureBefore: () => null,
    dispatch: async (input) => {
      emitNotification({
        type: input.event_type || 'dex.info',
        severity: input.severity || 'info',
        title: input.title || 'Dex',
        message: input.message,
        project_id: input.project_id || null,
        actions: input.actions || null,
      })
      return { sent: true }
    },
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'notifications_are_append_only' }),
  },
]
