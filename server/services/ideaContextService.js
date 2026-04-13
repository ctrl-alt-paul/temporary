/**
 * Ideas Lab context injection service — determines what context to prepend
 * to each CLI/OC chat turn based on Rules 1-5.
 * Keeps ideasService focused on CRUD; this handles prompt-level intelligence.
 */
import { getDb } from '../db/sqlite.js'
import { VALID_CANVAS_SECTIONS } from '../constants/sections.js'
import { getCanvasState, buildCanvasStateForPrompt, getIdea } from './ideasService.js'
import { getSettings } from './chatSettingsService.js'
import { buildIdeasLabSystemPrompt, buildIdeasLabRefresh, buildIdeasLabReminder } from '../prompts/ideasLabPromptBuilder.js'

// ─── Canvas Gap Line ──────────────────────────────────────────────────────

/**
 * Build a lightweight one-line canvas progress/gap summary (~30 tokens).
 * Sent on every turn as the agent's steering signal.
 * @param {string} ideaId
 * @returns {string}
 */
export function buildCanvasGapLine(ideaId) {
  const { sections, completionPct } = getCanvasState(ideaId)
  const totalItems = Object.values(sections).reduce((sum, items) => sum + items.length, 0)

  // Gaps: sections with zero items (excluding 'questions' from gap detection)
  const countable = VALID_CANVAS_SECTIONS.filter(s => s !== 'questions')
  const gaps = countable.filter(s => sections[s].length === 0)

  // Thin: sections with exactly 1 item (may need more depth)
  const thin = countable
    .filter(s => sections[s].length === 1)
    .map(s => `${s} (1)`)

  const parts = [`Canvas: ${completionPct}%`, `${totalItems} items`]
  if (gaps.length > 0) parts.push(`Gaps: ${gaps.join(', ')}`)
  else parts.push('All sections populated')
  if (thin.length > 0) parts.push(`Thin: ${thin.join(', ')}`)

  return `[${parts.join(' | ')}]`
}

// ─── Canvas Change Detection ──────────────────────────────────────────────

/**
 * Check if any canvas items were modified after the given timestamp.
 * @param {string} ideaId
 * @param {string} sinceIso - ISO timestamp to compare against
 * @returns {boolean}
 */
export function hasCanvasChangedSince(ideaId, sinceIso) {
  const db = getDb()
  const row = db.prepare(
    'SELECT MAX(updated_at) as latest FROM canvas_items WHERE idea_id = ?'
  ).get(ideaId)
  if (!row?.latest || !sinceIso) return false
  return row.latest > sinceIso
}

/**
 * Get the timestamp and count of messages for injection rule evaluation.
 * @param {string} ideaId
 * @returns {{ lastMessageAt: string|null, messageCount: number }}
 */
export function getMessageStats(ideaId) {
  const db = getDb()
  const row = db.prepare(
    'SELECT MAX(created_at) as last_at, COUNT(*) as total FROM idea_messages WHERE idea_id = ?'
  ).get(ideaId)
  return {
    lastMessageAt: row?.last_at || null,
    messageCount: row?.total || 0,
  }
}

// ─── Rule Evaluation ──────────────────────────────────────────────────────

/**
 * Evaluate Rules 1-5 and return the context to prepend to the user message.
 * @param {string} ideaId
 * @param {{ cli_session_id: string|null }} idea - The idea row
 * @returns {{ rule: number, content: string }}
 */
export function buildContextInjection(ideaId, idea) {
  const settings = getSettings('ideas', ideaId)
  const gapLine = buildCanvasGapLine(ideaId)
  const ideaName = idea?.name || 'Untitled'

  // Rule 1 — First turn (no CLI session)
  if (!idea?.cli_session_id) {
    const canvasText = buildCanvasStateForPrompt(ideaId)
    const fullContext = buildIdeasLabSystemPrompt(canvasText, ideaName)
    return { rule: 1, content: `${fullContext}\n\n${gapLine}` }
  }

  const { lastMessageAt, messageCount } = getMessageStats(ideaId)

  // Rule 4 — Resume after gap (last message older than threshold)
  if (lastMessageAt) {
    const hoursSince = (Date.now() - new Date(lastMessageAt).getTime()) / 3_600_000
    if (hoursSince >= settings.threshold_hours) {
      const canvasText = buildCanvasStateForPrompt(ideaId)
      const fullContext = buildIdeasLabSystemPrompt(canvasText, ideaName)
      return { rule: 4, content: `${fullContext}\n\n${gapLine}` }
    }
  }

  // Rule 3 — Canvas changed since last message
  if (lastMessageAt && hasCanvasChangedSince(ideaId, lastMessageAt)) {
    const canvasText = buildCanvasStateForPrompt(ideaId)
    const refresh = buildIdeasLabRefresh(canvasText, ideaName)
    return { rule: 3, content: `${refresh}\n\n${gapLine}` }
  }

  // Rule 5 — Periodic refresh (every N turns since last full injection)
  // Count user messages as turns (assistant messages are responses, not turns)
  const db = getDb()
  const userMsgCount = db.prepare(
    "SELECT COUNT(*) as c FROM idea_messages WHERE idea_id = ? AND role = 'user'"
  ).get(ideaId)
  const turnsSinceStart = userMsgCount?.c || 0
  if (turnsSinceStart > 0 && turnsSinceStart % settings.turn_refresh_count === 0) {
    const reminder = buildIdeasLabReminder()
    return { rule: 5, content: `${reminder}\n\n${gapLine}` }
  }

  // Rule 2 — Continuation, gap line only
  return { rule: 2, content: gapLine }
}
