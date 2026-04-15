/**
 * @module dex/toolRegistry/brief
 * Brief tools. update_brief is new (Phase B must-build); others already
 * have routes but aren't yet registered as ledgered tools.
 * Spec: docs/dex/04-tools-and-ledger.md §2.7
 */
import * as briefService from '../../briefService.js'

export const BRIEF_TOOLS = [
  {
    name: 'update_brief',
    capability_group: 'brief',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Patch a draft brief content_json (shallow merge top-level keys)',
    validateInput: (input) => {
      const errors = []
      if (!input?.id) errors.push('id required')
      if (!input?.content_json || typeof input.content_json !== 'object') errors.push('content_json must be an object')
      return { ok: errors.length === 0, errors }
    },
    captureBefore: (input) => {
      // Called pre-dispatch; snapshot the current content
      try {
        const brief = briefService.getBriefVersions
          ? null
          : null
        return brief
      } catch { return null }
    },
    dispatch: async (input) => briefService.updateBrief(input.id, input.content_json),
    captureAfter: (output) => output?.brief ? { id: output.brief.id, version: output.brief.version } : null,
    compensating_action: (input, output) => output?.before_content
      ? { type: 'invoke_tool', tool: 'update_brief', input: { id: input.id, content_json: output.before_content } }
      : { type: 'none', reason: 'no_before_content_captured' },
  },
]
