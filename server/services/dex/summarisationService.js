/**
 * @module dex/summarisationService
 * Lazy session summarisation and periodic notes compaction.
 *
 * Session summarisation: when a session's message count × avg token estimate
 * exceeds the configurable threshold (default 10k tokens), the oldest messages
 * are summarised into a compact summary stored in dex_sessions.summary.
 * Key facts are extracted and appended to dex_project_notes or dex_global_notes.
 *
 * Notes compaction: runs on a configurable cadence (default 24h) via the
 * heartbeat slow-tick. Compacts non-pinned notes that exceed the token budget.
 *
 * Both operations use a cheap model (configured via dex_settings or hardcoded
 * fallback) to minimise cost.
 *
 * Spec: docs/dex/02-dex-hq-ui-spec.md §3.3, docs/dex/10l-session-model.md
 */
import { getDb } from '../../db/sqlite.js'
import * as settings from './settingsService.js'
import * as memoryService from './memoryService.js'
import * as sessionService from './sessionService.js'

const SETTING_LAST_COMPACT = 'last_notes_compaction_at'
const AVG_TOKENS_PER_CHAR = 0.25 // rough estimate: 4 chars ≈ 1 token

// ─── Session summarisation ─────────────────────────────────────────────────

/**
 * Check if a session needs summarisation and perform it if so.
 * Called after each message insert (non-blocking) or periodically.
 * @param {string} sessionId
 */
export async function checkAndSummarise(sessionId) {
  const threshold = settings.get('session_summarisation_threshold', 10000)
  const messages = sessionService.listMessages(sessionId, { limit: 500 })
  if (messages.length === 0) return

  // Estimate total tokens from message body lengths
  const totalChars = messages.reduce((sum, m) => sum + (m.body?.length || 0), 0)
  const estimatedTokens = Math.round(totalChars * AVG_TOKENS_PER_CHAR)

  if (estimatedTokens < threshold) return

  // Session needs summarisation — take the oldest half of messages
  const midpoint = Math.floor(messages.length / 2)
  const oldMessages = messages.slice(0, midpoint)
  const oldText = oldMessages.map(m => `[${m.role}] ${m.body}`).join('\n\n')

  // Generate summary (simple extraction — no LLM call for now; when an LLM
  // call helper is wired in, replace this with a cheap-model summarise)
  const summary = buildSimpleSummary(oldMessages)

  // Store summary on session
  const session = sessionService.getSession(sessionId)
  if (!session) return
  sessionService.updateSession(sessionId, { summary })

  // Extract key facts to notes
  const noteBody = `Session summary (auto): ${summary}`
  if (session.project_id) {
    memoryService.appendProjectNote({ project_id: session.project_id, body: noteBody })
  } else {
    memoryService.appendGlobalNote({ body: noteBody })
  }

  console.log(`[Summarisation] Session ${sessionId}: ${estimatedTokens} tokens → summarised ${oldMessages.length} messages`)
}

/**
 * Build a simple summary from messages without an LLM call.
 * Extracts key sentences (first sentence of each Dex message).
 * @param {Array<{role:string, body:string}>} messages
 * @returns {string}
 */
function buildSimpleSummary(messages) {
  const dexMessages = messages.filter(m => m.role === 'dex')
  const keyPoints = dexMessages.slice(-5).map(m => {
    const firstSentence = m.body.split(/[.!?]\s/)[0]
    return firstSentence.length > 200 ? firstSentence.slice(0, 200) + '...' : firstSentence
  })
  return keyPoints.join('. ') || 'No summary available.'
}

// ─── Notes compaction ──────────────────────────────────────────────────────

/**
 * Check if notes compaction is due and run it if so.
 * Called from the heartbeat slow-tick.
 */
export function checkAndCompact() {
  const cadenceHours = settings.get('notes_compaction_cadence_hours', 24)
  const lastCompact = settings.get(SETTING_LAST_COMPACT, null)

  if (lastCompact) {
    const hoursSince = (Date.now() - new Date(lastCompact).getTime()) / 3_600_000
    if (hoursSince < cadenceHours) return
  }

  try {
    compactAllNotes()
    settings.set(SETTING_LAST_COMPACT, new Date().toISOString())
  } catch (err) {
    console.error('[Summarisation] Notes compaction failed:', err.message)
  }
}

/**
 * Compact notes across all scopes (global + each project).
 * Non-pinned notes exceeding ~3k tokens are merged into a single note.
 */
function compactAllNotes() {
  const TOKEN_BUDGET = 3000
  let compacted = 0

  // Global notes
  compacted += compactScope('global', null)

  // Per-project notes
  const projects = getDb().prepare(
    "SELECT DISTINCT project_id FROM dex_project_notes WHERE pinned = 0"
  ).all()
  for (const row of projects) {
    compacted += compactScope('project', row.project_id)
  }

  if (compacted > 0) {
    console.log(`[Summarisation] Compacted ${compacted} note groups`)
  }
}

/**
 * Compact notes for a single scope (global or one project).
 * @param {'global'|'project'} scope
 * @param {string|null} projectId
 * @returns {number} 1 if compacted, 0 if not needed
 */
function compactScope(scope, projectId) {
  const notes = scope === 'global'
    ? memoryService.listGlobalNotes({ pinned: false, limit: 100 })
    : memoryService.listProjectNotes({ project_id: projectId, pinned: false, limit: 100 })

  if (notes.length <= 1) return 0

  const totalChars = notes.reduce((sum, n) => sum + (n.body?.length || 0), 0)
  const estimatedTokens = Math.round(totalChars * AVG_TOKENS_PER_CHAR)

  if (estimatedTokens <= 3000) return 0

  // Compact: merge all non-pinned notes into one
  const mergedBody = notes.map(n => n.body).join('\n\n---\n\n')
  // Truncate to ~3k tokens worth of chars
  const maxChars = Math.round(3000 / AVG_TOKENS_PER_CHAR)
  const compactedBody = mergedBody.length > maxChars
    ? mergedBody.slice(0, maxChars) + '\n\n[...truncated during compaction]'
    : mergedBody

  const noteIds = notes.map(n => n.id)

  if (scope === 'global') {
    const newNote = memoryService.appendGlobalNote({ body: compactedBody })
    if (newNote?.id) {
      getDb().prepare('UPDATE dex_global_notes SET compacted_from_ids = ? WHERE id = ?').run(noteIds.join(','), newNote.id)
    }
    for (const id of noteIds) memoryService.deleteGlobalNote(id)
  } else {
    const newNote = memoryService.appendProjectNote({ project_id: projectId, body: compactedBody })
    if (newNote?.id) {
      getDb().prepare('UPDATE dex_project_notes SET compacted_from_ids = ? WHERE id = ?').run(noteIds.join(','), newNote.id)
    }
    for (const id of noteIds) memoryService.deleteProjectNote(id)
  }

  return 1
}
