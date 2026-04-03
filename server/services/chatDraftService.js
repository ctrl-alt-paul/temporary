/**
 * Chat draft persistence — get/save drafts keyed by context.
 * Extracted from server/index.js (R29).
 * @module server/services/chatDraftService
 */

import { getDb } from '../db/sqlite.js'

/**
 * Get a chat draft by context key.
 * @param {string} key
 * @returns {string} Draft text or empty string
 */
export function getDraft(key) {
  const db = getDb()
  const row = db.prepare('SELECT draft_text FROM chat_drafts WHERE context_key = ?').get(key)
  return row?.draft_text || ''
}

/**
 * Save or delete a chat draft.
 * @param {string} key
 * @param {string} text - Empty string deletes the draft
 */
export function saveDraft(key, text) {
  const db = getDb()
  if (text) {
    db.prepare("INSERT INTO chat_drafts (context_key, draft_text, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(context_key) DO UPDATE SET draft_text = ?, updated_at = datetime('now')")
      .run(key, text, text)
  } else {
    db.prepare('DELETE FROM chat_drafts WHERE context_key = ?').run(key)
  }
}
