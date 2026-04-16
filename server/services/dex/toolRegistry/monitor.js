/**
 * @module dex/toolRegistry/monitor
 * Monitor tools + dex_stop / dex_resume (used as common monitor actions).
 * Spec: docs/dex/08h-stop-and-safety.md + Phase B.3 monitor subsystem.
 */
import * as monitorService from '../monitorService.js'
import * as dexSettings from '../settingsService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

const VALID_KINDS = ['time_budget', 'credits_threshold', 'project_completion', 'task_failure']

export const MONITOR_TOOLS = [
  {
    name: 'create_monitor',
    capability_group: 'monitor',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a monitor that watches a condition and fires an action when matched. Kinds: time_budget | credits_threshold | project_completion | task_failure.',
    validateInput: (input) => {
      const errors = []
      if (!VALID_KINDS.includes(input?.kind)) errors.push(`kind must be one of ${VALID_KINDS.join('|')}`)
      if (!input?.condition || typeof input.condition !== 'object') errors.push('condition object required')
      if (!input?.action || typeof input.action !== 'object') errors.push('action object required')
      if (input?.action && !['invoke_tool', 'sequence'].includes(input.action.type)) errors.push('action.type must be invoke_tool|sequence')
      // Kind-specific sanity checks
      if (input?.kind === 'time_budget' && !(input?.condition?.duration_minutes > 0)) errors.push('time_budget requires condition.duration_minutes > 0')
      if (input?.kind === 'credits_threshold' && (!input?.condition?.provider || typeof input?.condition?.threshold_pct !== 'number')) errors.push('credits_threshold requires condition.provider + condition.threshold_pct')
      if ((input?.kind === 'project_completion' || input?.kind === 'task_failure') && !input?.project_id) errors.push('project_id required for this kind')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => monitorService.create({
      ...input,
      created_by: ctx.actor || 'dex',
      parent_action_id: ctx.parentActionId || null,
    }),
    captureAfter: (output) => output ? { id: output.id, kind: output.kind, status: output.status, label: output.label } : null,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'cancel_monitor', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'cancel_monitor',
    capability_group: 'monitor',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Cancel an active monitor (status → cancelled). Safe on already-resolved monitors.',
    validateInput: REQ_ID,
    captureBefore: (input) => monitorService.findById(input.id),
    dispatch: async (input) => monitorService.cancel(input.id),
    captureAfter: (output) => output ? { id: output.id, status: output.status } : null,
    compensating_action: () => ({ type: 'none', reason: 'monitor_cancel_one_way' }),
  },

  // ─── Dex runtime tools (used as monitor actions) ─────────────────────────
  {
    name: 'dex_stop',
    capability_group: 'dex_runtime',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Set dex_state to stopped_graceful | stopped_hard. Typically used as a monitor action ("stop when time_budget fires").',
    validateInput: (input) => ({
      ok: ['stopped_graceful', 'stopped_hard'].includes(input?.mode),
      errors: !['stopped_graceful', 'stopped_hard'].includes(input?.mode) ? ['mode must be stopped_graceful|stopped_hard'] : [],
    }),
    captureBefore: () => dexSettings.get('dex_state', null),
    dispatch: async (input) => { dexSettings.set('dex_state', input.mode); return { state: input.mode, reason: input.reason || null } },
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'invoke_tool', tool: 'dex_resume', input: {} }),
  },
  {
    name: 'dex_resume',
    capability_group: 'dex_runtime',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Clear dex_state (resume Dex after a stop). Typically CEO-invoked from Dex HQ.',
    validateInput: () => ({ ok: true, errors: [] }),
    captureBefore: () => dexSettings.get('dex_state', null),
    dispatch: async () => { const prev = dexSettings.get('dex_state', null); dexSettings.set('dex_state', null); return { resumed: true, prev_state: prev } },
    captureAfter: (output) => output,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'dex_stop', input: { mode: before } }
      : { type: 'none', reason: 'no_prior_state' },
  },
]
