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
 * @param {Object} [opts.settingsSummary]           {autonomyMode, slotMin, bufferMin, maxReschedule, authority:{approve_deliverable, approve_gate, tier_downgrade}}
 * @param {Map<string,string>} [opts.rationales]    task_id → plain-English rationale sentence
 * @returns {string}                                markdown body
 */
export function renderPlanMarkdown(plan, opts = {}) {
  const { projectName = null, settingsSummary = null, rationales = null } = opts
  const lines = []
  const headerTitle = projectName || plan.project_id || '(no project)'
  lines.push(`## Plan: ${plan.kind} — ${headerTitle}`)

  const summary = intentSummary(plan.intent)
  if (summary) lines.push(summary)

  // Settings summary block — tells the CEO what defaults/authority were
  // used to build this plan so they know what they're approving.
  if (settingsSummary) {
    lines.push('')
    lines.push(renderSettingsSummary(settingsSummary))
  }

  lines.push('')

  if (plan.tasks.length === 0) {
    lines.push(emptyTasksNote(plan.kind))
  } else {
    lines.push(renderTasksSection(plan, rationales))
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

function renderSettingsSummary(s) {
  const lines = ['**Settings used:**']
  lines.push(`- Autonomy mode: **${s.autonomyMode || 'manual'}**`)
  if (s.slotMin) lines.push(`- Slot min: ${s.slotMin}m`)
  if (s.bufferMin != null) lines.push(`- Reschedule buffer: ${s.bufferMin}m · max ${s.maxReschedule ?? 2} attempts`)
  const a = s.authority || {}
  const grants = []
  if (a.approve_deliverable) grants.push('approve deliverables')
  if (a.approve_gate) grants.push('advance gates')
  if (a.tier_downgrade) grants.push('downgrade tiers within floor')
  lines.push(`- Dex authority: ${grants.length ? grants.join(', ') : 'propose only (CEO approves each step)'}`)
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

function renderTasksSection(plan, rationales = null) {
  const n = plan.tasks.length
  const duration = plan.aggregates?.total_duration_min ?? 0
  const cost = plan.aggregates?.total_cost_usd ?? 0
  const lines = []
  lines.push(`**Tasks** (${n}, est ${duration}m, $${cost.toFixed(2)}):`)
  lines.push('')
  lines.push(renderCanonicalTable(plan))
  // Per-task rationale sub-list — rendered ONLY when the caller
  // supplies a Map (rationaleService already resolved either LLM-generated
  // prose or rule-based fallback). Keeps the canonical table clean and
  // puts explanations below so the table stays scannable.
  if (rationales && rationales.size > 0) {
    lines.push('')
    lines.push('**Why each specialist picked its tier:**')
    plan.tasks.forEach((t, i) => {
      const sentence = rationales.get(t.task_id)
      if (sentence) lines.push(`${i + 1}. ${sentence}`)
    })
  }
  return lines.join('\n')
}

/**
 * Canonical DraftPlan table. Columns are fixed so Dex posts identical
 * output every time — the Gloworm test had Dex improvising the column set
 * (engine/model/start sometimes missing), which made refined plans
 * inconsistent. Pipeline-mode plans (no scheduled_at) drop Start/End.
 */
export function renderCanonicalTable(plan) {
  const scheduled = plan.tasks.some(t => t.scheduled_at)
  const header = scheduled
    ? '| # | Task | Stage | Engine | Model | Start | End | Cost |'
    : '| # | Task | Stage | Engine | Model | Duration | Cost |'
  const rule = scheduled
    ? '|---|------|-------|--------|-------|-------|-----|------|'
    : '|---|------|-------|--------|-------|----------|------|'
  const rows = plan.tasks.map((t, i) => renderCanonicalRow(t, i + 1, scheduled))
  return [header, rule, ...rows].join('\n')
}

function renderCanonicalRow(task, index, scheduled) {
  const d = task.decision?.chosen ?? {}
  const engine = d.engine || '?'
  const model = d.model || '—'
  const stage = task.stage || '—'
  const cost = `$${(task.estimated_cost_usd ?? 0).toFixed(2)}`
  const atFloor =
    task.decision?.effective_floor != null &&
    d.tier != null &&
    d.tier === task.decision.effective_floor
  const flag = atFloor ? ' ⚠️' : ''
  const title = `${task.title}${flag}`
  if (scheduled) {
    const start = task.scheduled_at ? formatTime(task.scheduled_at) : '—'
    const end = task.block_end ? formatTime(task.block_end) : '—'
    return `| ${index} | ${title} | ${stage} | \`${engine}\` | ${model} | ${start} | ${end} | ${cost} |`
  }
  const duration = `${task.estimated_duration_min ?? 0}m`
  return `| ${index} | ${title} | ${stage} | \`${engine}\` | ${model} | ${duration} | ${cost} |`
}

function formatTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toISOString().slice(11, 16) // HH:MM UTC
}

// Kept for callers that render a single task line (used by the plan audit
// metadata renderer and a few tests). The canonical table above is what the
// chat sees.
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
