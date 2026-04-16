/**
 * Dual-transport chat hook for Dex HQ. Handles both OC Gateway (WebSocket)
 * and CLI engines (SSE) depending on the session's engine setting.
 * Manages message sending, streaming state, response persistence, and queue.
 * @module features/dex/hooks/useDexChat
 */
import { useState, useRef, useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { gateway } from '@/services/GatewayService'
import { sendMessage as gatewaySend } from '@/services/ChatService'
import { addMessage, updateSession } from '@/services/DexHqService'
import { useDexSettings } from './useDexSettings'
import type { DexSession } from '@/types/dex'
import type { ChatEventPayload } from '@/types'

interface StreamEvent {
  type: 'text' | 'tool' | 'done' | 'error'
  text?: string
  tool?: string
  input?: string
  message?: string
  cost?: number
  usage?: Record<string, number>
  sessionId?: string
}

interface UseDexChatReturn {
  /** Send a message to Dex in the active session. */
  send: (text: string) => void
  /** Whether a response is currently streaming. */
  streaming: boolean
  /** Accumulated streaming text (for progressive display). */
  streamingText: string
  /** Whether a send is pending (between click and first stream event). */
  sendPending: boolean
  /** Queued messages (sent while streaming). */
  queue: Array<{ id: string; text: string }>
  /** Remove a queued message. */
  removeQueued: (id: string) => void
  /** Abort the current stream. */
  abort: () => void
}

/**
 * Chat hook for a single Dex HQ session. Selects transport based on engine.
 * OC Gateway (engine=openclaw): uses WebSocket via GatewayService.
 * CLI engines (claude-code/codex/cursor): uses SSE via /api/dex/chat/stream.
 */
export function useDexChat(session: DexSession | null): UseDexChatReturn {
  const queryClient = useQueryClient()
  const settings = useDexSettings()
  const [streaming, setStreaming] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [sendPending, setSendPending] = useState(false)
  const [queue, setQueue] = useState<Array<{ id: string; text: string }>>([])
  const abortRef = useRef<AbortController | null>(null)
  const runIdRef = useRef<string>('')
  const queueCounter = useRef(0)

  const sessionId = session?.id ?? null
  const engine = session?.engine ?? settings.get('dex_chat_engine', 'openclaw') as string
  const model = session?.model ?? settings.get('dex_chat_model', null) as string | null
  const isOC = engine === 'openclaw'

  // OC Gateway: listen for chat events to detect response completion
  useEffect(() => {
    if (!isOC) return
    const unsubscribe = gateway.onEvent((ev) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as ChatEventPayload
      if (payload.runId !== runIdRef.current) return

      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return

      runIdRef.current = ''
      setStreaming(false)
      setStreamingText('')

      // Persist the assistant response
      if (sessionId && payload.state === 'final') {
        queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })
      }

      // Drain queue
      setQueue(prev => {
        if (prev.length > 0) {
          const [next, ...rest] = prev
          setTimeout(() => sendInternal(next.text), 100)
          return rest
        }
        return prev
      })
    })
    return unsubscribe
  }, [isOC, sessionId, queryClient]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Internal send — dispatches to OC or CLI path. */
  const sendInternal = useCallback(async (text: string) => {
    if (!sessionId) return
    setSendPending(true)
    setStreaming(true)
    setStreamingText('')

    try {
      if (isOC) {
        // OC Gateway path — WebSocket
        const sessionKey = `dex-hq:${sessionId}`

        // Persist CEO message
        await addMessage(sessionId, { role: 'ceo', body: text })
        queryClient.invalidateQueries({ queryKey: ['dex-messages', sessionId] })

        // Push model to OC session if configured
        if (model) {
          const { patchSession } = await import('@/services/SessionService')
          await patchSession(sessionKey, { model }).catch(() => {})
        }

        const { runId, error } = await gatewaySend(sessionKey, text)
        setSendPending(false)
        if (error) {
          setStreaming(false)
          console.error('[useDexChat] Gateway send error:', error.message)
          return
        }
        runIdRef.current = runId
      } else {
        // CLI engine path — SSE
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
          setStreaming(false)
          return
        }

        const reader = res.body?.getReader()
        if (!reader) {
          setStreaming(false)
          return
        }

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

                // Store engine session ID for resume
                if (event.sessionId) {
                  await updateSession(sessionId, { cli_session_id: event.sessionId })
                }

                // Drain queue
                setQueue(prev => {
                  if (prev.length > 0) {
                    const [next, ...rest] = prev
                    setTimeout(() => sendInternal(next.text), 100)
                    return rest
                  }
                  return prev
                })
              } else if (event.type === 'error') {
                setStreaming(false)
                setStreamingText('')
                console.error('[useDexChat] Stream error:', event.message)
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
  }, [sessionId, isOC, engine, model, queryClient])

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
