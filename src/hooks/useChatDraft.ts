// Shared hook for server-backed chat draft load/save with debounce.

import { useState, useEffect, useRef, useCallback } from 'react'
import { saveDraft, loadDraft } from '@/services/ChatService'

/**
 * Manages server-persisted chat draft state with debounced saving.
 * Loads draft on mount / key change, saves on draft change (debounced 500ms),
 * and flushes on unmount.
 */
export function useChatDraft(key: string) {
  const [draft, setDraft] = useState('')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keyRef = useRef(key)
  const draftRef = useRef(draft)

  // Keep refs in sync
  keyRef.current = key
  draftRef.current = draft

  // Load draft when key changes
  useEffect(() => {
    if (!key) return
    setDraft('')
    loadDraft(key).then(stored => {
      if (stored && keyRef.current === key) setDraft(stored)
    })
  }, [key])

  // Debounced save on draft change
  useEffect(() => {
    if (!key) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      saveDraft(key, draft).catch(() => {})
    }, 500)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [draft, key])

  // Flush on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (keyRef.current && draftRef.current) {
        saveDraft(keyRef.current, draftRef.current).catch(() => {})
      }
    }
  }, [])

  const save = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (key) await saveDraft(key, draftRef.current).catch(() => {})
  }, [key])

  const load = useCallback(async () => {
    if (!key) return
    const stored = await loadDraft(key)
    if (stored) setDraft(stored)
  }, [key])

  return { draft, setDraft, saveDraft: save, loadDraft: load }
}
