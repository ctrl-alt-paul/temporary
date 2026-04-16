/**
 * Dual-transport chat hook for Dex HQ. Handles both OC Gateway (WebSocket)
 * and CLI engines (SSE) depending on the session's engine setting.
 *
 * OC Gateway path: fetches context prefix from backend, prepends to message,
 * sends via WebSocket, extracts response from event payload, persists to
 * dex_messages. Follows the IdeasLabPage pattern.
 *
 * CLI path: sends via SSE to /api/dex/chat/stream (backend handles context).
 *
 * @module features/dex/hooks/useDexChat
 */
import { useState, useRef, useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { gateway } from '@/services/GatewayService'
import { sendMessage as gatewaySend, getChatHistory } from '@/services/ChatService'
import { addMessage, updateSession } from '@/services/DexHqService'
import { fetchJson } from '@/services/apiClient'
import { extractTextFromEventMessage } from '@/utils/chatUtils'
import { useDexSettings } from './useDexSettings'
import type { DexSession } from '@/types/dex'
import type { ChatEventPayload } from '@/types'

interface StreamEvent {
  type: 'text' | 'tool' | 'done' | 'error'
  text?: string
  message?: string
  cost?: number
  usage?: Record<string, number>
  sessionId?: string
}

interface UseDexChatReturn {
  send: (text: string) => void
  streaming: boolean
  streamingText: string
  sendPending: boolean
  queue: Array<{ id: string; text: string }>
  removeQueued: (id: string) => void
  abort: () => void
}

export function useDexChat(session: DexSession | null): UseDexChatReturn {
  const queryClient = useQueryClient()
  const settings = useDexSettings()
  const [streaming, setStreaming] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [sendPending, setSendPending] = useState(false)
  const [queue, setQueue] = useState<Array<{ id: string; text: string }>>([])
  const abortRef = useRef<AbortController | null>(null)
  const runIdRef = useRef<string>('')
  const sessionIdRef = useRef<string | null>(null)
  const queueCounter = useRef(0)

  const sessionId = session?.id ?? null
  sessionIdRef.current = sessionId
  const engine = session?.engine ?? settings.get('dex_chat_engine', 'openclaw') as string
  const model = session?.model ?? settings.get('dex_chat_model', null) as string | null
  const isOC = engine === 'openclaw'

  /** Drain the queue — send the next message if any. */
  const drainQueue = useCallback(() => {
    setQueue(prev => {
      if (prev.length > 0) {
        const [next, ...rest] = prev
        setTimeout(() => sendInternal(next.text), 100) // eslint-disable-line @typescript-eslint/no-use-before-define
        return rest
      }
      return prev
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // OC Gateway: listen for chat events — extract response + persist
  useEffect(() => {
    if (!isOC) return
    const unsubscribe = gateway.onEvent(async (ev) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as ChatEventPayload & { message?: unknown; sessionKey?: string }
      if (payload.runId !== runIdRef.current) return

      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return

      const currentSessionId = sessionIdRef.current
      runIdRef.current = ''
      setStreaming(false)
      setStreamingText('')

      if (payload.state === 'error') {
        const errMsg = (payload as { errorMessage?: string }).errorMessage || 'Agent encountered an error'
        console.error('[useDexChat] Run error:', errMsg)
        if (currentSessionId) {
          await addMessage(currentSessionId, { role: 'dex', body: `Error: ${errMsg}` }).catch(() => {})
          queryClient.invalidateQueries({ queryKey: ['dex-messages', currentSessionId] })
        }
        return
      }

      if (payload.state === 'aborted') return

      // state === 'final' — extract response text and persist
      if (!currentSessionId) return
      try {
        // Primary: extract from event payload.message
        let assistantText = extractTextFromEventMessage(payload.message) || ''

        // Fallback: fetch from gateway chat history
        if (!assistantText && payload.sessionKey) {
          const { messages: history } = await getChatHistory(payload.sessionKey, 50)
          for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].role === 'assistant') {
              const text = extractTextFromEventMessage(history[i])
              if (text) { assistantText = text; break }
            }
          }
        }

        if (assistantText) {
          await addMessage(currentSessionId, { role: 'dex', body: assistantText })
        }

        queryClient.invalidateQueries({ queryKey: ['dex-messages', currentSessionId] })
      } catch (err) {
        console.error('[useDexChat] Failed to extract/persist response:', err)
        queryClient.invalidateQueries({ queryKey: ['dex-messages', currentSessionId] })
      }

      drainQueue()
    })
    return unsubscribe
  }, [isOC, queryClient, drainQueue])

  /** Fetch context prefix from backend for OC Gateway messages. */
  const getContextPrefix = useCallback(async (): Promise<string> => {
    if (!sessionId) return ''
    try {
      const { context } = await fetchJson<{ context: string }>(`/dex/chat/context?sessionId=${sessionId}`)
      return context || ''
    } catch (err) {
      console.error('[useDexChat] Failed to fetch context:', err)
      return ''
    }
  }, [sessionId])

  /** Internal send — dispatches to OC or CLI path. */
  const sendInternal = useCallback(async (text: string) => {
    if (!sessionId) return
    setSendPending(true)
    setStreaming(true)
    setStreamingText('')

    try {
      if (isOC) {
        // OC Gateway path — WebSocket with context injection
        const sessionKey = `dex-hq:${sessionId}`

        // Persist CEO message (the raw user text, not with context prefix)
        await addMessage(sessionId, { role: 'ceo', body: text })
        queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })

        // Push model to OC session if configured
        if (model) {
          const { patchSession } = await import('@/services/SessionService')
          await patchSession(sessionKey, { model }).catch(() => {})
        }

        // Fetch context and prepend to message
        const context = await getContextPrefix()
        const fullMessage = context
          ? `${context}\n\n---\n\nCEO:\n${text}`
          : text

        const { runId, error } = await gatewaySend(sessionKey, fullMessage)
        setSendPending(false)
        if (error) {
          setStreaming(false)
          console.error('[useDexChat] Gateway send error:', error.message)
          await addMessage(sessionId, { role: 'dex', body: `Error: ${error.message}` }).catch(() => {})
          queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })
          return
        }
        runIdRef.current = runId

      } else {
        // CLI engine path — SSE (backend handles context injection)
        const controller = new AbortController()
        abortRef.current = controller

        const res = await fetch('/api/dex/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, message: text, engine, model }),
          signal: controller.signal,
        })

        setSendPending(false)

        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
          console.error('[useDexChat] SSE error:', err.error)
          // Show error in chat so user sees it
          await addMessage(sessionId, { role: 'dex', body: `Error: ${err.error || 'Request failed'}` }).catch(() => {})
          queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })
          setStreaming(false)
          return
        }

        const reader = res.body?.getReader()
        if (!reader) { setStreaming(false); return }

        const decoder = new TextDecoder()
        let buffer = ''
        let accumulated = ''

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue
            try {
              const event: StreamEvent = JSON.parse(line.slice(6))
              if (event.type === 'text' && event.text) {
                accumulated += event.text
                setStreamingText(accumulated)
              } else if (event.type === 'done') {
                setStreaming(false)
                setStreamingText('')
                queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })
                if (event.sessionId) {
                  await updateSession(sessionId, { cli_session_id: event.sessionId })
                }
                drainQueue()
              } else if (event.type === 'error') {
                setStreaming(false)
                setStreamingText('')
                console.error('[useDexChat] Stream error:', event.message)
                await addMessage(sessionId, { role: 'dex', body: `Error: ${event.message || 'Stream failed'}` }).catch(() => {})
                queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })
              }
            } catch { /* malformed SSE */ }
          }
        }
      }
    } catch (err) {
      setSendPending(false)
      setStreaming(false)
      setStreamingText('')
      if ((err as Error).name !== 'AbortError') {
        console.error('[useDexChat] Send failed:', err)
      }
    }
  }, [sessionId, isOC, engine, model, queryClient, getContextPrefix, drainQueue])

  /** Public send — queues if already streaming. */
  const send = useCallback((text: string) => {
    if (!text.trim() || !sessionId) return
    if (streaming || sendPending) {
      setQueue(prev => [...prev, { id: String(++queueCounter.current), text: text.trim() }])
      return
    }
    sendInternal(text.trim())
  }, [sessionId, streaming, sendPending, sendInternal])

  const removeQueued = useCallback((id: string) => {
    setQueue(prev => prev.filter(q => q.id !== id))
  }, [])

  const abort = useCallback(() => {
    abortRef.current?.abort()
    runIdRef.current = ''
    setStreaming(false)
    setStreamingText('')
  }, [])

  return { send, streaming, streamingText, sendPending, queue, removeQueued, abort }
}
