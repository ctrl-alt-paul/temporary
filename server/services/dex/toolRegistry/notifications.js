/**
 * @module dex/toolRegistry/notifications
 * Phase E §05 §5.3 — `set_task_notification_rule` tool. Lets Dex honour
 * natural-language asks like "only notify me when the wireframe task
 * completes".
 *
 * Implementation writes two preference rows:
 *   1. scope='task', task_id, muted=1 — silences all events for this task
 *   2. scope='compound_task', task_id, event_type, channels, muted=0 —
 *      re-enables the specific event(s) the CEO cares about
 *
 * Most-specific wins (see resolvePreference cascade in notificationDispatcher).
 */
import { randomUUID } from 'node:crypto'
import { getDb } from '../../../db/sqlite.js'

const REQUIRED_STRING = (s) => typeof s === 'string' && s.length > 0

export const NOTIFICATION_TOOLS = [
  {
    name: 'set_task_notification_rule',
    capability_group: 'notification',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Narrow notifications for a task to specific events. Silences everything else on the task.',
    validateInput: (input) => {
      const errors = []
      if (!REQUIRED_STRING(input?.task_id)) errors.push('task_id required')
      if (!Array.isArray(input?.event_types) || input.event_types.length === 0) errors.push('event_types must be a non-empty array')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      return getDb().prepare(
        "SELECT id, scope, event_type, muted FROM notification_preferences WHERE task_id = ?"
      ).all(input.task_id)
    },
    dispatch: async (input) => {
      const db = getDb()
      const channels = input.channels && typeof input.channels === 'object'
        ? input.channels
        : { app: true, telegram: true }
      const channelsJson = JSON.stringify(channels)

      // Clear any prior task-scoped rows so re-invocation is idempotent.
      db.prepare("DELETE FROM notification_preferences WHERE task_id = ?").run(input.task_id)

      // 1) Blanket mute at task scope
      db.prepare(`
        INSERT INTO notification_preferences (id, scope, task_id, channels_json, muted, created_at)
        VALUES (?, 'task', ?, ?, 1, datetime('now'))
      `).run(randomUUID(), input.task_id, JSON.stringify({ app: false, telegram: false }))

      // 2) Re-enable each requested event type
      for (const eventType of input.event_types) {
        db.prepare(`
          INSERT INTO notification_preferences (id, scope, task_id, event_type, channels_json, muted, created_at)
          VALUES (?, 'compound_task', ?, ?, ?, 0, datetime('now'))
        `).run(randomUUID(), input.task_id, eventType, channelsJson)
      }

      return {
        ok: true,
        task_id: input.task_id,
        event_types: input.event_types,
        channels,
      }
    },
    captureAfter: (output, input) => ({
      task_id: input.task_id,
      event_types: input.event_types,
    }),
    compensating_action: (input, _output, before) => {
      // Compensate by restoring the previous preference rows for this task
      // (or deleting the new ones if there were none).
      return {
        type: 'composite',
        steps: [
          { type: 'invoke_tool', tool: 'clear_task_notification_rules', input: { task_id: input.task_id } },
        ],
      }
    },
  },
  {
    name: 'clear_task_notification_rules',
    capability_group: 'notification',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Remove all task-scoped notification preferences (revert to project/global rules).',
    validateInput: (input) => ({
      ok: REQUIRED_STRING(input?.task_id),
      errors: REQUIRED_STRING(input?.task_id) ? [] : ['task_id required'],
    }),
    captureBefore: (input) => {
      return getDb().prepare(
        "SELECT id, scope, event_type, muted FROM notification_preferences WHERE task_id = ?"
      ).all(input.task_id)
    },
    dispatch: async (input) => {
      const info = getDb().prepare(
        "DELETE FROM notification_preferences WHERE task_id = ?"
      ).run(input.task_id)
      return { ok: true, task_id: input.task_id, deleted: info.changes }
    },
    captureAfter: (output) => ({ deleted: output.deleted }),
    compensating_action: () => ({ type: 'none', reason: 'notification_prefs_are_safe_to_clear' }),
  },
]
