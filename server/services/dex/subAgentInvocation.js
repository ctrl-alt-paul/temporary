/**
 * @module dex/subAgentInvocation
 * Unified entry point for spawning a sub-agent. One call = one fresh spawn
 * (CLI process or OC gateway turn) that produces a transcript; we parse the
 * transcript and issue any proposed tool calls through the toolbelt as
 * children of the spawn's ledger row.
 *
 * V1 = transcript-parse only. Mid-execution tool calling (where the sub-agent
 * observes tool results live) is a deferred upgrade — see docs/dex/04-tools-
 * and-ledger.md §12 and docs/dex/08d-sub-agent-invocation.md §8.
 *
 * Spec: docs/dex/08d-sub-agent-invocation.md
 */
import * as ledger from './ledger.js'
import * as concurrencyGate from './gates/concurrencyGate.js'
import * as dexSettings from './settingsService.js'
import * as toolbelt from './toolbelt.js'
import { resolveTier } from './tierResolver.js'
import { parseTranscript } from './transcriptParser.js'
import { spawnCliEngine } from '../cliEngineService.js'
import { sendAndStream } from '../gatewayHttpClient.js'
import { getProject } from '../projectService.js'
import { getDb } from '../../db/sqlite.js'
import { createHash } from 'node:crypto'

/**
 * Resolve the effective autonomy mode for a project. Missing or unset
 * defaults to 'manual'. Sub-agent tool calls flow through the toolbelt in
 * this mode, so autonomous projects get autonomous child-call semantics.
 */
function resolveProjectMode(projectId) {
  if (!projectId) return 'manual'
  try {
    const project = getProject(projectId)
    return project?.dex_autonomy_mode || 'manual'
  } catch { return 'manual' }
}

const TIER_TIMEOUTS_MS = {
  1: 30 * 60 * 1000,   // 30 min for deep reasoning work
  2: 15 * 60 * 1000,
  3: 10 * 60 * 1000,
}

/**
 * @typedef {Object} InvokeSubAgentArgs
 * @property {'rift'|'nova'|'knox'|'stitch'|'stride'|'echo'} agentKey
 * @property {string} taskType              'spec' | 'feature' | 'scaffolding' | ...
 * @property {string} prompt                full assembled prompt
 * @property {string} [stage]               for stage-setting override lookup
 * @property {string} [projectId]
 * @property {string} [projectPath]         absolute fs path for CLI engines
 * @property {string} [taskId]              for task-pin override + transcript file
 * @property {string} [parentActionId]      the Dex action that spawned this
 * @property {string} [sessionId]
 * @property {AbortSignal} [signal]
 * @property {boolean} [_throttled]         pre-set by toolbelt ctx when budget throttle active
 */

/**
 * @typedef {Object} InvokeSubAgentResult
 * @property {boolean} ok
 * @property {string} actionId                           parent spawn ledger row id
 * @property {object} [output]                            { summary, toolCallsIssued, failures, parsed }
 * @property {string} [error]
 * @property {'concurrency_timeout'|'no_tier'|'spawn'|'timeout'|'budget'} [reason]
 */

/**
 * @param {InvokeSubAgentArgs} args
 * @returns {Promise<InvokeSubAgentResult>}
 */
export async function invokeSubAgent(args) {
  const { agentKey, taskType, prompt, stage, projectId, projectPath, taskId, parentActionId, sessionId, signal, _throttled } = args

  // 1. Resolve tier → {engine, model}
  // Pass taskPriority so tier resolver can escalate instead of blindly
  // downgrading critical/high-priority tasks to Cursor/Minimax under budget pressure.
  const taskPriority = taskId ? lookupTaskPriority(taskId) : null
  const resolved = resolveTier({ agentKey, taskType, stage, projectId, taskId, throttle: !!_throttled, taskPriority })
  if (!resolved) {
    return { ok: false, actionId: '', reason: 'no_tier', error: `no tier configured for agent "${agentKey}"` }
  }

  // Priority-aware escalation: tier resolver flags needs_escalation when budget
  // pressure would force a quality-risky downgrade on a critical/high task.
  // Instead of proceeding at an inadequate tier, queue an approval so the CEO
  // decides whether to accept the quality risk or wait for credits to recover.
  if (resolved.needs_escalation) {
    const { enqueue } = await import('./approvalsService.js')
    const approvalId = enqueue({
      actor: `sub-agent:${agentKey}`,
      target_tool: 'spawn_sub_agent',
      target_input: args,
      project_id: projectId,
      session_id: sessionId,
      parent_action_id: parentActionId,
      reason: 'tier_downgrade_blocked_by_priority',
      severity: 'warn',
    })
    return {
      ok: false, actionId: '', reason: 'tier_escalation',
      error: resolved.reason,
      queued_approval_id: approvalId,
    }
  }

  // 2. Concurrency acquire
  let token
  try {
    token = await concurrencyGate.acquire(agentKey)
  } catch (err) {
    return { ok: false, actionId: '', reason: 'concurrency_timeout', error: err.message }
  }

  // 3. Write parent ledger row — synchronous, before spawn
  const promptHash = createHash('sha256').update(prompt).digest('hex').slice(0, 16)
  const actionId = ledger.writeStart({
    actor: `sub-agent:${agentKey}`,
    tool_name: 'spawn_sub_agent',
    entity_type: 'sub_agent_spawn',
    entity_id: null,
    project_id: projectId || null,
    input: {
      agentKey, taskType, tier: resolved.tier, engine: resolved.engine, model: resolved.model,
      prompt_hash: promptHash, prompt_len: prompt.length, source: resolved.source,
    },
    parent_action_id: parentActionId || null,
    session_id: sessionId || null,
    severity: 'info',
    metadata: { tier_source: resolved.source, throttled: !!_throttled },
  })

  try {
    // Guard: CLI engines require a projectPath. validateInput on the tool
    // should catch this, but the helper is also callable directly so belt
    // and braces here.
    if (resolved.engine !== 'openclaw' && !projectPath) {
      ledger.writeDispatchFailure(actionId, new Error('projectPath_required_for_cli_engines'))
      return { ok: false, actionId, reason: 'spawn', error: 'projectPath_required_for_cli_engines' }
    }

    // 4. Dispatch per engine
    const spawnResult = await dispatchSpawn({ resolved, prompt, projectPath, taskId, signal, agentKey, actionId })
    if (!spawnResult.ok) {
      ledger.writeDispatchFailure(actionId, new Error(spawnResult.error || 'spawn_failed'))
      return { ok: false, actionId, reason: spawnResult.reason || 'spawn', error: spawnResult.error }
    }

    // 5. Parse transcript
    const parsed = parseTranscript(spawnResult.text)

    // 6. Issue child tool calls
    const failures = []
    const childActionIds = []
    let issued = 0
    for (const call of parsed.toolCalls) {
      if (call.error) {
        failures.push({ tool: call.tool, error: `unparseable_input: ${call.error}`, raw: call.raw.slice(0, 200) })
        continue
      }
      const result = await toolbelt.invoke(call.tool, call.input || {}, {
        actor: `sub-agent:${agentKey}`,
        parentActionId: actionId,
        sessionId,
        projectId,
        // Sub-agent child tool calls run under the project's current autonomy
        // mode. Autonomous projects bypass approval for allowlisted tools;
        // supervised projects queue approvals; manual projects don't gate
        // (though in practice sub-agents only run in supervised/autonomous).
        mode: resolveProjectMode(projectId),
      })
      if (result.ok) {
        issued++
        if (result.actionId) childActionIds.push(result.actionId)
      } else {
        failures.push({ tool: call.tool, reason: result.reason, error: result.error, queued_approval_id: result.queued_approval_id })
      }
    }

    // 7. Close parent ledger row
    ledger.updateAfter(actionId, {
      output: {
        summary: parsed.summary.slice(0, 4000),
        completed: parsed.completed,
        toolCallsIssued: issued,
        toolCallsProposed: parsed.toolCalls.length,
        failures,
        warnings: parsed.warnings,
        truncated: parsed.truncated,
        token_usage: spawnResult.usage || null,
      },
      after_snapshot: {
        bugFixes: parsed.bugFixes,
        taskPlan: parsed.taskPlan,
      },
      // Task #46 — build a composite recipe from the child actions that
      // actually landed. Reverting the spawn now cascades into reverting
      // every child tool call in reverse creation order. The spawn itself
      // has no state to revert beyond its children's effects; the
      // composite dispatcher walks those as revert targets.
      compensating_action: childActionIds.length > 0
        ? {
            type: 'composite',
            steps: [...childActionIds].reverse().map(actId => ({
              type: 'invoke_tool', tool: 'revert_action', input: { actionId: actId },
            })),
            note: 'reverts each child tool call the sub-agent produced, in reverse order',
          }
        : { type: 'none', reason: 'no_child_actions_to_cascade' },
    })

    return { ok: true, actionId, output: { summary: parsed.summary, toolCallsIssued: issued, failures, parsed } }
  } finally {
    concurrencyGate.release(agentKey, token)
  }
}

// ─── Dispatch (per-engine) ─────────────────────────────────────────────────

async function dispatchSpawn({ resolved, prompt, projectPath, taskId, signal, agentKey, actionId }) {
  const timeout = TIER_TIMEOUTS_MS[resolved.tier || 1] || TIER_TIMEOUTS_MS[1]

  if (resolved.engine === 'openclaw') {
    const sessionKey = `${agentKey}-${actionId}`
    const res = await sendAndStream(sessionKey, prompt, { model: resolved.model, signal })
    if (res.error) return { ok: false, error: res.error }
    return { ok: true, text: res.text, usage: res.usage }
  }

  // CLI engine (claude-code / codex / cursor)
  const res = await spawnCliEngine(resolved.engine, {
    projectPath,
    prompt,
    model: resolved.model,
    timeout,
    taskId,
  })
  // spawnCliEngine resolves with either an object including stdout/output, or { error, timedOut }
  if (res?.timedOut) return { ok: false, reason: 'timeout', error: 'spawn_timed_out' }
  if (res?.error) return { ok: false, error: res.error }
  return { ok: true, text: res?.output || res?.stdout || '', usage: res?.usage || null }
}

function lookupTaskPriority(taskId) {
  try {
    const row = getDb().prepare('SELECT priority FROM tasks WHERE id = ?').get(taskId)
    return row?.priority || null
  } catch { return null }
}

