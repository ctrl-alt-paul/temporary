/**
 * @module dex/toolRegistry/scan
 * Discovery / research scan tools. Spec 04 §2.8.
 */
import * as scanRunService from '../../scanRunService.js'
import * as scanProfileService from '../../scanProfileService.js'

const REQ_ID = (i) => ({ ok: !!i?.id, errors: !i?.id ? ['id required'] : [] })

export const SCAN_TOOLS = [
  {
    name: 'run_scan',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Kick off a scan run (mode: open|competitive|feature, depth: quick|deep)',
    validateInput: (input) => {
      const errors = []
      if (!['open', 'competitive', 'feature'].includes(input?.mode)) errors.push('mode must be open|competitive|feature')
      if (!['quick', 'deep'].includes(input?.depth || 'quick')) errors.push('depth must be quick|deep')
      if (!input?.config || typeof input.config !== 'object') errors.push('config object required')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input) => scanRunService.createAndExecuteScan(
      input.mode, input.depth || 'quick', input.config, input.trigger_type || 'manual', input.model || null
    ),
    captureAfter: (output) => output ? { id: output.id, mode: output.mode, depth: output.depth, status: output.status } : null,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'cancel_scan_run', input: { id: output.id } }
      : { type: 'none', reason: 'scan_not_started' },
  },
  {
    name: 'cancel_scan_run',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Cancel a running scan',
    validateInput: REQ_ID,
    captureBefore: (input) => scanRunService.getScanRun(input.id),
    dispatch: async (input) => scanRunService.cancelScanRun(input.id),
    captureAfter: (output) => output,
    compensating_action: () => ({ type: 'none', reason: 'scan_cancel_is_one_way' }),
  },
  {
    name: 'create_scan_profile',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Create a reusable scan profile template',
    validateInput: (input) => ({
      ok: !!input?.name && !!input?.mode,
      errors: [!input?.name && 'name required', !input?.mode && 'mode required'].filter(Boolean),
    }),
    captureBefore: () => null,
    dispatch: async (input) => scanProfileService.createProfile(input),
    captureAfter: (output) => output ? { id: output.id, name: output.name } : null,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'delete_scan_profile', input: { id: output.id } }
      : { type: 'none', reason: 'create_failed' },
  },
  {
    name: 'update_scan_profile',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Update a scan profile',
    validateInput: REQ_ID,
    captureBefore: (input) => scanProfileService.getProfile(input.id),
    dispatch: async (input) => { const { id, ...patch } = input; return scanProfileService.updateProfile(id, patch) },
    captureAfter: (output) => output,
    compensating_action: (input, _o, before) => before
      ? { type: 'invoke_tool', tool: 'update_scan_profile', input: { id: input.id, ...before } }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'delete_scan_profile',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'warn',
    description: 'Delete a scan profile',
    validateInput: REQ_ID,
    captureBefore: (input) => scanProfileService.getProfile(input.id),
    dispatch: async (input) => { scanProfileService.deleteProfile(input.id); return { id: input.id, deleted: true } },
    captureAfter: () => null,
    compensating_action: (_i, _o, before) => before
      ? { type: 'invoke_tool', tool: 'create_scan_profile', input: before, note: 'recreated (new id)' }
      : { type: 'none', reason: 'no_before_snapshot' },
  },
  {
    name: 'run_scan_profile',
    capability_group: 'scan',
    danger_zone: false, requires_approval_in: [], severity: 'info',
    description: 'Execute a scan from a saved profile',
    validateInput: REQ_ID,
    captureBefore: () => null,
    dispatch: async (input) => scanProfileService.runProfile(input.id),
    captureAfter: (output) => output ? { run_id: output.id, profile_id: input => input } : null,
    compensating_action: (_i, output) => output?.id
      ? { type: 'invoke_tool', tool: 'cancel_scan_run', input: { id: output.id } }
      : { type: 'none', reason: 'no_run_id' },
  },
]
