/**
 * @module dex/toolRegistry/subagent
 * Sub-agent spawn tool. Dispatches via lazy import of subAgentInvocation.js
 * to avoid the circular dependency (subAgentInvocation → toolbelt → registry).
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2.13, docs/dex/08d-sub-agent-invocation.md
 */

export const SUBAGENT_TOOLS = [
  {
    name: 'spawn_sub_agent',
    capability_group: 'subagent',
    danger_zone: false,
    requires_approval_in: [],
    severity: 'info',
    description: 'Spawn a sub-agent for one task; parses its transcript and issues child tool calls',
    validateInput: (input) => {
      const errors = []
      if (!input?.agentKey) errors.push('agentKey required')
      if (!input?.taskType) errors.push('taskType required')
      if (typeof input?.prompt !== 'string' || input.prompt.length < 10) errors.push('prompt required (min 10 chars)')
      // CLI engines operate on a project directory; without projectPath they
      // would run in PS's CWD and could modify the Mission Control repo.
      // OpenClaw-gateway tier doesn't need a path, so only require it when
      // the caller hasn't indicated gateway dispatch via engine='openclaw'.
      const willUseGateway = input?.engine === 'openclaw'
      if (!willUseGateway && !input?.projectPath) {
        errors.push('projectPath required (CLI engines cannot run without a project directory)')
      }
      return { ok: errors.length === 0, errors }
    },
    captureBefore: () => null,
    dispatch: async (input, ctx) => {
      const { invokeSubAgent } = await import('../subAgentInvocation.js')
      return invokeSubAgent({
        ...input,
        parentActionId: ctx.parentActionId,
        sessionId: ctx.sessionId,
        _throttled: ctx._throttle,
      })
    },
    captureAfter: (output) => output?.output
      ? { summary: output.output.summary?.slice(0, 500), toolCallsIssued: output.output.toolCallsIssued }
      : null,
    compensating_action: () => ({ type: 'none', reason: 'sub_agent_spawn_result_is_transcript_history' }),
  },
]
