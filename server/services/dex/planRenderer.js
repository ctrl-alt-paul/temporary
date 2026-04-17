/**
 * @module dex/planRenderer
 * §04 §3.2 — markdown renderer for a DraftPlan. Produces the chat-ready body
 * with inline action suggestions; the chat UI renders the options as buttons
 * that POST to /api/dex/plans/:id/decide.
 *
 * Pure function — no DB, no side effects.
 *
 * Spec: docs/dex/phase-e/04-completion-workflow.md §3.2
 */

/**
 * Render a DraftPlan to a markdown string.
 *
 * @param {Object} plan                             DraftPlan from draftPlanBuilder
 * @param {Object} [opts]
 * @param {string} [opts.projectName]               display name for the header
 * @returns {string}                                markdown body
 */
export function renderPlanMarkdown(plan, opts = {}) {
  const { projectName = null } = opts
  const lines = []
  const headerTitle = projectName || plan.project_id || '(no project)'
  lines.push(`## Plan: ${plan.kind} — ${headerTitle}`)

  const summary = intentSummary(plan.intent)
  if (summary) lines.push(summary)
  lines.push('')

  if (plan.tasks.length === 0) {
    lines.push(emptyTasksNote(plan.kind))
  } else {
    lines.push(renderTasksSection(plan))
  }
  lines.push('')
  lines.push(renderBudgetLine(plan))

  if (plan.risks && plan.risks.length > 0) {
    lines.push('')
    lines.push('**Risks:**')
    for (const r of plan.risks) lines.push(`- ${r}`)
  }

  lines.push('')
  lines.push(renderOptionsLine(plan.options || []))

  return lines.join('\n')
}

function intentSummary(intent) {
  if (!intent || !intent.intent) return ''
  const params = intent.params && Object.keys(intent.params).length > 0
    ? ` (${summariseParams(intent.params)})`
    : ''
  return `Intent: \`${intent.intent}\`${params}`
}

function summariseParams(params) {
  const order = ['project_name', 'stage', 'start_at', 'deadline', 'window_hours', 'engine', 'model', 'optimize', 'topic', 'proposal_id']
  const parts = []
  for (const key of order) {
    if (params[key] != null && params[key] !== '') parts.push(`${key}=${params[key]}`)
  }
  // Stable trailing append for any params not in the ordered list.
  for (const [k, v] of Object.entries(params)) {
    if (!order.includes(k) && v != null && v !== '') parts.push(`${k}=${v}`)
  }
  return parts.join(', ')
}

function renderTasksSection(plan) {
  const n = plan.tasks.length
  const duration = plan.aggregates?.total_duration_min ?? 0
  const cost = plan.aggregates?.total_cost_usd ?? 0
  const lines = []
  lines.push(`**Tasks** (${n}, est ${duration}m, $${cost.toFixed(2)}):`)
  plan.tasks.forEach((t, i) => {
    lines.push(renderTaskLine(t, i + 1))
  })
  return lines.join('\n')
}

function renderTaskLine(task, index) {
  const d = task.decision?.chosen ?? {}
  const engine = d.engine || '?'
  const model = d.model ? `/${d.model}` : ''
  const tier = d.tier != null ? `tier ${d.tier}` : 'tier ?'
  const cost = `$${(task.estimated_cost_usd ?? 0).toFixed(2)}`
  const duration = `${task.estimated_duration_min ?? 0}m`
  const atFloor =
    task.decision?.effective_floor != null &&
    d.tier != null &&
    d.tier === task.decision.effective_floor
  const flag = atFloor ? ' [at floor]' : ''
  return `${index}. [${engine}${model}] ${task.title} — ${tier}, ${cost}, ${duration}${flag}`
}

function renderBudgetLine(plan) {
  const budgetPct = plan.aggregates?.budget_pct_after ?? 0
  const providerCounts = plan.aggregates?.credits_required_by_provider ?? {}
  const providers = Object.entries(providerCounts)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ')
  const providerText = providers || 'none'
  return `**Budget after:** ${budgetPct}%  **Credits pressure:** ${providerText}`
}

function renderOptionsLine(options) {
  if (!options || options.length === 0) return '**Options:** (none)'
  return `**Options:** ${options.map(o => `[${o.label}]`).join(' ')}`
}

function emptyTasksNote(kind) {
  if (kind === 'review' || kind === 'research' || kind === 'validation') {
    return `_No tasks yet — ${kind} kinds synthesise tasks via Dex tools in Group 3 (§10)._`
  }
  return '_No matching tasks found._'
}

export const __test__ = { summariseParams, renderTaskLine, renderBudgetLine }
