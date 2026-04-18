/**
 * @module dex/rationaleService
 * Per-task tier-selection rationale generation for DraftPlans. Three modes
 * governed by `dex_settings.plan_rationale_mode`:
 *
 *   - `off`     — rule-based one-liner ("Nova — tier-2 by role default").
 *   - `cached`  — LLM call per novel (role, task_type, tier, signals-hash)
 *                 combination; identical combos reuse cached prose.
 *   - `fresh`   — LLM call every plan.
 *
 * Single LLM call per plan when in cached/fresh mode — the plan is
 * summarised in one prompt, Dex returns a JSON array of rationale strings
 * keyed by task_id. Cache is in-process (resets on restart) — low-stakes
 * prose.
 *
 * Spec: docs/dex/phase-e/03-tier-resolution.md §4 (decision record has
 * `rationale` + `signals_considered` already written by the resolver; this
 * service turns those data points into plain English).
 */
import * as settingsService from './settingsService.js'
import { createConversation } from '../llmConversation.js'
import { randomUUID } from 'node:crypto'
import crypto from 'node:crypto'

/** In-process cache: Map<signatureHash, rationaleText> */
const cache = new Map()

const DEFAULT_MODE = 'cached'

/** @returns {'off'|'cached'|'fresh'} */
export function getMode() {
  const m = settingsService.get('plan_rationale_mode', DEFAULT_MODE)
  return (['off', 'cached', 'fresh'].includes(m)) ? m : DEFAULT_MODE
}

/**
 * Generate rationales for every task in a DraftPlan. Returns a Map keyed
 * by task_id with the plain-English sentence for that task.
 *
 * Non-throwing — on LLM failure or unexpected output, falls back to the
 * rule-based one-liner for each affected task so the plan still renders.
 *
 * @param {Object} plan       DraftPlan with `tasks[]` populated
 * @returns {Promise<Map<string, string>>}  task_id → rationale
 */
export async function generateRationales(plan) {
  const out = new Map()
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : []
  if (tasks.length === 0) return out

  const mode = getMode()

  // Off: rule-based only.
  if (mode === 'off') {
    for (const t of tasks) out.set(t.task_id, ruleBased(t))
    return out
  }

  // Identify which tasks can use cached rationales.
  const toGenerate = []
  for (const t of tasks) {
    const sig = taskSignature(t)
    const cached = mode === 'cached' ? cache.get(sig) : null
    if (cached) {
      out.set(t.task_id, cached)
    } else {
      toGenerate.push({ task: t, signature: sig })
    }
  }

  if (toGenerate.length === 0) return out

  // Single LLM call for all uncached tasks in this plan.
  try {
    const text = await callLlmForBatch(toGenerate.map(({ task }) => task))
    const parsed = parseRationaleJson(text)
    for (const { task, signature } of toGenerate) {
      const sentence = parsed[task.task_id] || ruleBased(task)
      out.set(task.task_id, sentence)
      if (mode === 'cached') cache.set(signature, sentence)
    }
  } catch (err) {
    console.warn(`[rationaleService] LLM failed, falling back to rule-based: ${err.message}`)
    for (const { task } of toGenerate) out.set(task.task_id, ruleBased(task))
  }

  return out
}

/** Clear the cache — used in tests and by CEO via settings. */
export function clearCache() {
  cache.size > 0 && console.log(`[rationaleService] Clearing cache (${cache.size} entries)`)
  cache.clear()
}

export const __test__ = { cache, taskSignature, ruleBased, parseRationaleJson }

// ─── Internals ───────────────────────────────────────────────────────────

/** Specialist label map — phase-e/01 §1 roster. */
const SPECIALIST_LABELS = {
  knox: 'Knox', nova: 'Nova', stitch: 'Stitch',
  stride: 'Stride', rift: 'Rift', echo: 'Echo',
}

/** Stable signature for cache keying: role, task_type, tier, signals list. */
function taskSignature(task) {
  const chosen = task?.decision?.chosen ?? {}
  const signals = (task?.decision?.signals_considered || []).slice().sort()
  const payload = JSON.stringify({
    role: task?.role ?? task?.decision?.role ?? null,
    task_type: task?.task_type ?? null,
    tier: chosen.tier ?? null,
    engine: chosen.engine ?? null,
    model: chosen.model ?? null,
    floor: task?.decision?.effective_floor ?? null,
    at_floor: task?.decision?.at_floor === true,
    signals,
  })
  return crypto.createHash('sha1').update(payload).digest('hex')
}

/** Rule-based fallback sentence — no LLM. */
function ruleBased(task) {
  const d = task?.decision || {}
  const chosen = d.chosen || {}
  const roleKey = task?.role || d.role || 'specialist'
  const specialist = SPECIALIST_LABELS[roleKey] || roleKey.charAt(0).toUpperCase() + roleKey.slice(1)
  const tier = chosen.tier ?? '?'
  const engine = chosen.engine || 'unknown'
  const model = chosen.model ? `/${chosen.model}` : ''
  const atFloor = d.effective_floor != null && chosen.tier === d.effective_floor

  // decision.rationale is an ARRAY of signal strings from the tier
  // resolver (e.g. ["Role default (nova): tier-1", "Pin applied (task_pin): claude-code/sonnet"]).
  // Join with "; " for readability. If it's missing, derive from
  // effective_floor + at_floor.
  let reason
  if (Array.isArray(d.rationale) && d.rationale.length > 0) {
    reason = d.rationale.join('; ')
  } else if (typeof d.rationale === 'string' && d.rationale) {
    reason = d.rationale
  } else if (atFloor) {
    reason = 'at specialist floor — cheaper tier would breach quality'
  } else {
    reason = 'role default for this task type'
  }
  return `${specialist} picked tier-${tier} (${engine}${model}) — ${reason}.`
}

/** Parse the JSON rationale array/object returned by the LLM. */
function parseRationaleJson(text) {
  if (!text) return {}
  // The LLM may wrap in ```json fences; strip.
  const clean = String(text).replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
  try {
    const parsed = JSON.parse(clean)
    if (Array.isArray(parsed)) {
      const map = {}
      for (const entry of parsed) {
        if (entry && typeof entry === 'object' && entry.task_id) map[entry.task_id] = entry.rationale || entry.text
      }
      return map
    }
    if (parsed && typeof parsed === 'object') return parsed
  } catch { /* fall through */ }
  return {}
}

async function callLlmForBatch(tasks) {
  const sessionKey = `dex-rationale-${randomUUID().slice(0, 8)}`
  const convo = createConversation(sessionKey, null)

  // Build a compact payload. Each row: task_id, role, task_type, chosen
  // tier/engine/model, floor, signals, role-level rationale.
  const payload = tasks.map(t => ({
    task_id: t.task_id,
    title: t.title,
    role: t.decision?.role ?? null,
    task_type: t.task_type ?? null,
    tier: t.decision?.chosen?.tier ?? null,
    engine: t.decision?.chosen?.engine ?? null,
    model: t.decision?.chosen?.model ?? null,
    effective_floor: t.decision?.effective_floor ?? null,
    signals: t.decision?.signals_considered ?? [],
    rule_rationale: t.decision?.rationale ?? null,
  }))

  const prompt = [
    'You are Dex explaining to the CEO (plain English, no jargon) WHY each specialist picked its tier for each task.',
    'Each row has: role (specialist), task_type, chosen tier/engine/model, effective floor, and signal list.',
    'Return a JSON array [{task_id, rationale}]. One sentence per task, 120 chars max, no list formatting.',
    'Name the specialist (Knox/Nova/Stitch/Stride/Rift/Echo) and the concrete reason they landed on this tier.',
    '',
    'Tasks:',
    JSON.stringify(payload, null, 2),
  ].join('\n')

  const result = await convo.send(prompt, {
    label: 'dex-rationale',
    // No schema validation — free-form sentences, tolerant parse.
  })
  return result?.raw || ''
}
