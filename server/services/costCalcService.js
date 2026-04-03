/** @module server/services/costCalcService */

/**
 * Cost calculation — token counting and pricing for LLM task executions.
 *
 * Extracted from orchestratorService (R32).
 * - calculateCost — token count * price per token
 * - getModelPricing — reads config for model pricing data
 * - getProjectCostSummary — aggregates cost data from task_deliverables
 */

import { getDb } from '../db/sqlite.js'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

// ─── Cost Calculation ───────────────────────────────────────────────────

export function calculateCost(model, tokensInput, tokensOutput) {
  const pricing = getModelPricing(model)
  if (!pricing) return 0
  return (tokensInput / 1_000_000) * pricing.input + (tokensOutput / 1_000_000) * pricing.output
}

export function getModelPricing(model) {
  if (!model) return null
  try {
    const configPath = join(process.env.HOME || '', '.openclaw', 'openclaw.json')
    if (!existsSync(configPath)) return null
    const config = JSON.parse(readFileSync(configPath, 'utf8'))
    const providers = config?.models?.providers || {}

    const parts = model.split('/')
    if (parts.length === 2) {
      const prov = providers[parts[0]]
      if (prov) {
        const m = prov.models?.find(m => m.id === parts[1])
        if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
      }
    }

    for (const prov of Object.values(providers)) {
      const m = prov.models?.find(m => m.id === model || m.id === parts[parts.length - 1])
      if (m?.cost) return { input: m.cost.input || 0, output: m.cost.output || 0 }
    }

    return null
  } catch {
    return null
  }
}

export function getProjectCostSummary(projectId) {
  const db = getDb()

  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(tokens_input), 0) as total_input,
      COALESCE(SUM(tokens_output), 0) as total_output,
      COALESCE(SUM(cost_usd), 0) as total_cost,
      COUNT(*) as deliverable_count
    FROM task_deliverables WHERE project_id = ? AND archived_at IS NULL
  `).get(projectId)

  const byDepartment = db.prepare(`
    SELECT d.name as department,
      COALESCE(SUM(td.tokens_input), 0) as tokens_input,
      COALESCE(SUM(td.tokens_output), 0) as tokens_output,
      COALESCE(SUM(td.cost_usd), 0) as cost_usd,
      COUNT(*) as deliverable_count
    FROM task_deliverables td
    LEFT JOIN departments d ON d.id = td.department_id
    WHERE td.project_id = ? AND td.archived_at IS NULL
    GROUP BY td.department_id
  `).all(projectId)

  const project = db.prepare('SELECT token_budget FROM projects WHERE id = ?').get(projectId)

  return {
    ...totals,
    totalTokens: totals.total_input + totals.total_output,
    byDepartment,
    budget: project?.token_budget || null,
  }
}
