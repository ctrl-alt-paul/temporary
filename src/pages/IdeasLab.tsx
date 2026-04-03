/**
 * Ideas Lab — the most important page in Project Studio.
 * Desktop: split panel — conversation (left) + canvas (right).
 * Mobile: tabbed view — Chat | Canvas.
 * List view when no idea is selected.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ArrowLeft, Send, Loader2, FileText, Pin, MessageSquare, LayoutGrid, Volume2, VolumeX, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { IdeasList } from '@/components/ideas/IdeasList'
import { CanvasPanel } from '@/components/ideas/CanvasPanel'
import {
  listIdeas, createIdea, getIdea, updateIdea, deleteIdea, duplicateIdea,
  addMessage, addCanvasItem, updateCanvasItem as updateCanvasItemApi, deleteCanvasItem,
  getPromptState, parseExtractions, generateBrief, retractBrief,
  STATUS_LABELS, SECTION_LABELS, CANVAS_SECTIONS,
} from '@/services/IdeasService'
import type { CanvasState, CanvasSection, Extraction, IdeaMessage } from '@/services/IdeasService'
import { sendMessage, getChatHistory } from '@/services/ChatService'
import { gateway } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { renderAssistantMarkdown } from '@/ui/markdown'
import { useVoiceInput, applyVoiceCommands } from '@/hooks/useVoiceInput'
import { useVoiceTTS } from '@/hooks/useVoiceTTS'
import { ChatInputBar } from '@/components/chat/ChatInputBar'




/** Extract assistant text from a gateway chat event's payload.message */
function extractTextFromEventMessage(message: unknown): string | null {
  if (!message || typeof message !== 'object') return null
  const msg = message as any
  if (Array.isArray(msg.content)) {
    const parts = msg.content
      .filter((b: any) => b.type === 'text' && b.text)
      .map((b: any) => b.text)
    if (parts.length > 0) return parts.join('\n')
  }
  if (typeof msg.text === 'string' && msg.text.trim()) return msg.text
  if (typeof msg.content === 'string' && msg.content.trim()) return msg.content
  return null
}

/** Apply extractions to canvas — handles add, update, and remove */
async function applyExtractions(
  ideaId: string,
  extractions: Extraction[],
  canvas: CanvasState,
  msgId: string,
) {
  const affected: string[] = []

  for (const ext of extractions) {
    affected.push(ext.section)

    if (ext.action === 'add') {
      await addCanvasItem(ideaId, {
        section: ext.section,
        content: ext.content,
        priority: ext.priority || undefined,
        severity: ext.severity || undefined,
        blocking: ext.blocking,
        rationale: ext.rationale || undefined,
        sourceMessageId: msgId,
      })
    } else if (ext.action === 'update') {
      // Find the best matching item in the section to update
      const sectionItems = canvas.sections[ext.section] || []
      const match = sectionItems.find(item =>
        item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
        ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
      )
      if (match) {
        await updateCanvasItemApi(ideaId, match.id, {
          content: ext.content,
          ...(ext.priority ? { priority: ext.priority } : {}),
          ...(ext.severity ? { severity: ext.severity } : {}),
          ...(ext.rationale ? { rationale: ext.rationale } : {}),
        })
      } else {
        // No match found — treat as add
        await addCanvasItem(ideaId, {
          section: ext.section,
          content: ext.content,
          priority: ext.priority || undefined,
          severity: ext.severity || undefined,
          blocking: ext.blocking,
          rationale: ext.rationale || undefined,
          sourceMessageId: msgId,
        })
      }
    } else if (ext.action === 'remove') {
      const sectionItems = canvas.sections[ext.section] || []
      const match = sectionItems.find(item =>
        item.content.toLowerCase().includes(ext.content.toLowerCase().slice(0, 20)) ||
        ext.content.toLowerCase().includes(item.content.toLowerCase().slice(0, 20))
      )
      if (match) {
        await deleteCanvasItem(ideaId, match.id)
      }
    }
  }

  return [...new Set(affected)]
}

// ─── Pin to Canvas context menu ──────────────────────────────────────────

interface PinMenuProps {
  x: number; y: number
  onPin: (section: CanvasSection) => void
  onClose: () => void
}

function PinToCanvasMenu({ x, y, onPin, onClose }: PinMenuProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  return (
    <div
      ref={ref}
      className="fixed z-50 bg-bg-secondary border border-border rounded-lg shadow-xl py-1 min-w-[180px] animate-fade-in"
      style={{ left: Math.min(x, window.innerWidth - 200), top: Math.min(y, window.innerHeight - 400) }}
    >
      <div className="px-3 py-1.5 text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
        Pin to Canvas
      </div>
      {CANVAS_SECTIONS.map(section => (
        <button
          key={section}
          onClick={() => { onPin(section); onClose() }}
          className="flex items-center gap-2 w-full px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors text-left"
        >
          <Pin className="w-3 h-3 text-accent-cyan shrink-0" />
          {SECTION_LABELS[section]}
        </button>
      ))}
    </div>
  )
}

// ─── Main Component ──────────────────────────────────────────────────────

export default function IdeasLab() {
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(searchParams.get('idea') || searchParams.get('open'))

  // Sync selectedIdeaId ↔ URL ?idea= param (persists across navigation)
  useEffect(() => {
    const urlIdea = searchParams.get('idea') || searchParams.get('open')
    if (urlIdea && urlIdea !== selectedIdeaId) {
      setSelectedIdeaId(urlIdea)
      // Normalize to ?idea= if came from ?open=
      if (searchParams.get('open')) {
        const next = new URLSearchParams(searchParams)
        next.delete('open')
        next.set('idea', urlIdea)
        setSearchParams(next, { replace: true })
      }
    }
  }, [searchParams])

  // Update URL when idea selection changes
  useEffect(() => {
    const urlIdea = searchParams.get('idea')
    if (selectedIdeaId && selectedIdeaId !== urlIdea) {
      const next = new URLSearchParams(searchParams)
      next.set('idea', selectedIdeaId)
      setSearchParams(next, { replace: true })
    } else if (!selectedIdeaId && urlIdea) {
      const next = new URLSearchParams(searchParams)
      next.delete('idea')
      setSearchParams(next, { replace: true })
    }
  }, [selectedIdeaId])
  const [mobileTab, setMobileTab] = useState<'chat' | 'canvas'>('chat')
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)

  // ─── Server-backed draft persistence ─────────────────────────────────
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load draft from server on idea change
  useEffect(() => {
    if (!selectedIdeaId) return
    fetch(`/api/chat-draft/${encodeURIComponent('idea:' + selectedIdeaId)}`)
      .then(r => r.ok ? r.json() : { draft: '' })
      .then(d => { if (d.draft) setInput(d.draft) })
      .catch(() => {})
  }, [selectedIdeaId])

  // Save draft to server on input change (debounced)
  useEffect(() => {
    if (!selectedIdeaId) return
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => {
      fetch(`/api/chat-draft/${encodeURIComponent('idea:' + selectedIdeaId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: input }),
      }).catch(() => {})
    }, 500)
  }, [input, selectedIdeaId])
  const [flashSections, setFlashSections] = useState<Set<string>>(new Set())
  const [pinMenu, setPinMenu] = useState<{ x: number; y: number; messageId: string; text: string } | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const { isConnected } = useGatewayStatus()

  // ─── Voice input & TTS ───────────────────────────────────────────────
  const handleAppendText = useCallback((text: string) => {
    setInput(prev => {
      const joined = !prev
        ? text
        : (prev.endsWith('\n') || /^[\n.,!?]/.test(text))
          ? prev + text
          : prev + ' ' + text
      return applyVoiceCommands(joined)
    })
  }, [])
  const voice = useVoiceInput(handleAppendText)
  const tts = useVoiceTTS()
  const [ttsEnabled, setTtsEnabled] = useState(false)

  const handleVoiceSend = () => {
    if (!input.trim()) return
    voice.stop()
    setTimeout(() => handleSend(), 50)
  }

  // ─── Queries ───────────────────────────────────────────────────────────

  const ideasQuery = useQuery({ queryKey: ['ideas'], queryFn: listIdeas })

  const ideaQuery = useQuery({
    queryKey: ['idea', selectedIdeaId],
    queryFn: () => getIdea(selectedIdeaId!),
    enabled: !!selectedIdeaId,
  })

  const idea = ideaQuery.data?.idea ?? null
  const messages = ideaQuery.data?.messages ?? []

  // Auto-speak new assistant messages when TTS active
  // Must be after `messages` declaration to avoid temporal dead zone
  const lastSpokenRef = useRef<string>('')
  useEffect(() => {
    if (!ttsEnabled || !tts.isSupported) return
    if (!messages.length) return
    const last = messages[messages.length - 1]
    if (last.role !== 'assistant') return
    if (last.content === lastSpokenRef.current) return
    lastSpokenRef.current = last.content
    voice.pauseForTTS()
    tts.speak(last.content, () => voice.resumeAfterTTS())
  }, [messages, ttsEnabled, tts, voice])
  const emptyCanvas: CanvasState = {
    sections: Object.fromEntries(CANVAS_SECTIONS.map(s => [s, []])) as any,
    completionPct: 0, filledSections: 0, totalSections: 9,
  }
  const canvas: CanvasState = ideaQuery.data?.canvas ?? emptyCanvas
  const latestBrief = ideaQuery.data?.brief ?? null
  const briefGeneratedAt = latestBrief?.created_at ?? null
  const brief = ideaQuery.data?.brief ?? null

  // ─── Mutations ─────────────────────────────────────────────────────────

  const createMutation = useMutation({
    mutationFn: createIdea,
    onSuccess: (newIdea) => {
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
      setSelectedIdeaId(newIdea.id)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteIdea,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ideas'] }),
  })

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => updateIdea(id, { status: status as any }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ideas'] }),
  })

  const duplicateMutation = useMutation({
    mutationFn: duplicateIdea,
    onSuccess: (newIdea) => {
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
      setSelectedIdeaId(newIdea.id)
    },
  })

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => updateIdea(id, { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ideas'] }),
  })

  // ─── Scroll ────────────────────────────────────────────────────────────

  // Scroll to bottom on new messages or when sending
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, sending])

  // Scroll to bottom when opening an idea, when data loads, or when switching back to chat tab
  useEffect(() => {
    if (!selectedIdeaId || messages.length === 0) return
    // RAF + timeout ensures DOM has rendered the messages before scrolling
    const raf = requestAnimationFrame(() => {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
      }, 50)
    })
    return () => cancelAnimationFrame(raf)
  }, [selectedIdeaId, ideaQuery.dataUpdatedAt, mobileTab])

  // ─── Flash effect ──────────────────────────────────────────────────────

  const flashSection = useCallback((sections: string[]) => {
    setFlashSections(new Set(sections))
    setTimeout(() => setFlashSections(new Set()), 1500)
    // On mobile, briefly switch to canvas tab to show the flash
    if (!isDesktop && sections.length > 0) {
      setMobileTab('canvas')
      setTimeout(() => setMobileTab('chat'), 2500)
    }
  }, [isDesktop])

  // ─── Send message ─────────────────────────────────────────────────────

  // Track current run so the event listener can match it
  const currentRunIdRef = useRef<string>('')
  const selectedIdeaIdRef = useRef<string | null>(null)
  selectedIdeaIdRef.current = selectedIdeaId

  // Subscribe to gateway chat events — handles response arrival + extraction
  useEffect(() => {
    const unsubscribe = gateway.onEvent(async (ev: any) => {
      if (ev.event !== 'chat' || !ev.payload) return
      const payload = ev.payload as { runId?: string; sessionKey?: string; state?: string; errorMessage?: string }
      const done = payload.state === 'final' || payload.state === 'aborted' || payload.state === 'error'
      if (!done) return
      if (payload.runId !== currentRunIdRef.current) return

      const ideaId = selectedIdeaIdRef.current
      currentRunIdRef.current = ''
      setSending(false)

      if (payload.state === 'error') {
        const errMsg = payload.errorMessage || 'Agent encountered an error'
        console.error('[IdeasLab] Run error:', errMsg)
        if (ideaId) {
          await addMessage(ideaId, 'assistant', `⚠️ Error: ${errMsg}`)
          queryClient.invalidateQueries({ queryKey: ['idea', ideaId] })
        }
        return
      }

      if (payload.state === 'aborted') {
        setSending(false)
        return
      }

      // state === 'final' — extract response directly from event payload
      if (!ideaId) return
      try {
        // Primary: extract from event payload.message (no extra WS call needed)
        let assistantText = extractTextFromEventMessage((payload as any).message) || ''

        // Fallback: fetch from chat history if event message is empty
        if (!assistantText && payload.sessionKey) {
          const { messages: history } = await getChatHistory(payload.sessionKey, 50)
          for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].role === 'assistant') {
              const text = extractTextFromEventMessage(history[i])
              if (text) { assistantText = text; break }
            }
          }
        }

        if (!assistantText) return

        const { displayText, extractions } = await parseExtractions(assistantText)
        const savedMsg = await addMessage(ideaId, 'assistant', displayText, {
          extractions: extractions.length > 0 ? extractions : undefined,
        })

        if (extractions.length > 0) {
          const currentCanvas = queryClient.getQueryData<any>(['idea', ideaId])?.canvas ?? canvas
          const affected = await applyExtractions(ideaId, extractions, currentCanvas, savedMsg.id)
          flashSection(affected)
        }

        queryClient.invalidateQueries({ queryKey: ['idea', ideaId] })
      } catch (err) {
        console.error('[IdeasLab] Failed to process response:', err)
      }
    })
    return unsubscribe
  }, [queryClient, canvas, flashSection])

  const handleSend = async () => {
    if (!input.trim() || !selectedIdeaId || sending || !isConnected) return
    const userText = input.trim()
    setInput('')
    setSending(true)

    try {
      await addMessage(selectedIdeaId, 'user', userText)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })

      const { systemPrompt } = await getPromptState(selectedIdeaId)
      const sessionKey = `ideas-lab:${selectedIdeaId}`
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\n${userText}`

      const { runId, error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)

      // Store runId — the event listener above will handle the response
      currentRunIdRef.current = runId
    } catch (err) {
      console.error('[IdeasLab] Send failed:', err)
      await addMessage(selectedIdeaId, 'assistant', `⚠️ Error: ${(err as Error).message}`)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
      setSending(false)
    }
  }

  // ─── Manual pin ────────────────────────────────────────────────────────

  const handleContextMenu = (e: React.MouseEvent, msg: IdeaMessage) => {
    if (msg.role !== 'assistant') return
    e.preventDefault()
    const selectedText = window.getSelection()?.toString().trim()
    setPinMenu({
      x: e.clientX,
      y: e.clientY,
      messageId: msg.id,
      text: selectedText || msg.content,
    })
  }

  const handleManualPin = async (section: CanvasSection) => {
    if (!pinMenu || !selectedIdeaId) return
    await addCanvasItem(selectedIdeaId, {
      section,
      content: pinMenu.text.slice(0, 500),
      sourceMessageId: pinMenu.messageId,
    })
    flashSection([section])
    queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
    setPinMenu(null)
  }

  // ─── Canvas operations ─────────────────────────────────────────────────

  const handleUpdateCanvasItem = async (itemId: string, updates: any) => {
    if (!selectedIdeaId) return
    await updateCanvasItemApi(selectedIdeaId, itemId, updates)
    queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
  }

  const handleDeleteCanvasItem = async (itemId: string) => {
    if (!selectedIdeaId) return
    await deleteCanvasItem(selectedIdeaId, itemId)
    queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
  }

  const handleAddCanvasItem = async (section: CanvasSection, content: string) => {
    if (!selectedIdeaId) return
    await addCanvasItem(selectedIdeaId, { section, content })
    queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
  }

  // ─── Brief generation ─────────────────────────────────────────────────

  const handleGenerateBrief = async () => {
    if (!selectedIdeaId) return
    try {
      await generateBrief(selectedIdeaId)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const handleRetractBrief = async () => {
    if (!brief?.id) return
    if (!confirm('Retract this brief and return to exploring?')) return
    try {
      await retractBrief(brief.id)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
    } catch (err) {
      alert((err as Error).message)
    }
  }

  // ─── Render: List view ────────────────────────────────────────────────

  if (!selectedIdeaId) {
    return (
      <PageContainer>
        <PageHeader title="Ideas Lab" description="Explore, debate, and refine product ideas" />
        <IdeasList
          ideas={ideasQuery.data ?? []}
          onSelect={(idea) => setSelectedIdeaId(idea.id)}
          onCreate={(name) => createMutation.mutate(name)}
          onDelete={(id) => deleteMutation.mutate(id)}
          onUpdateStatus={(id, status) => updateStatusMutation.mutate({ id, status })}
          onRename={(id, name) => renameMutation.mutate({ id, name })}
          onDuplicate={(id) => duplicateMutation.mutate(id)}
        />
      </PageContainer>
    )
  }

  // ─── Shared: Message bubble ────────────────────────────────────────────

  const renderMessage = (msg: IdeaMessage) => {
    const isUser = msg.role === 'user'
    const meta = msg.meta_json ? JSON.parse(msg.meta_json) : null
    const hasExtractions = meta?.extractions?.length > 0

    return (
      <div
        key={msg.id}
        className={cn('flex', isUser ? 'justify-end' : 'justify-start')}
        onContextMenu={(e) => handleContextMenu(e, msg)}
      >
        <div
          className={cn(
            'max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed',
            isUser
              ? 'bg-accent-cyan/10 border border-accent-cyan/20 text-text-primary'
              : 'bg-bg-tertiary border border-border text-text-primary'
          )}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap break-words">{msg.content}</div>
          ) : (
            <div
              className="chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words
                [&_strong]:font-bold [&_em]:italic
                [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3
                [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5
                [&_li]:mt-1
                [&_code]:font-mono [&_code]:text-[0.78rem]
                [&_code]:inline-flex [&_code]:items-center
                [&_code]:px-2 [&_code]:py-0.5 [&_code]:rounded-md
                [&_code]:bg-bg-secondary [&_code]:text-text-primary [&_code]:border [&_code]:border-border
                [&_pre]:bg-bg-secondary [&_pre]:rounded-md [&_pre]:p-3
                [&_pre_code]:text-xs
                [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold
                [&_blockquote]:border-l-2 [&_blockquote]:border-accent-cyan/40 [&_blockquote]:pl-3 [&_blockquote]:text-text-secondary"
              dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(msg.content) }}
            />
          )}
          {hasExtractions && (
            <div className="flex items-center gap-1 mt-2 pt-2 border-t border-border/50 text-[10px] text-accent-cyan">
              <Pin className="w-3 h-3" />
              <span>{meta.extractions.length} item{meta.extractions.length > 1 ? 's' : ''} captured to canvas</span>
            </div>
          )}
          {!isUser && (
            <div className="mt-1 text-[10px] text-text-tertiary/40">
              Right-click to pin to canvas
            </div>
          )}
        </div>
      </div>
    )
  }

  // ─── Shared: Input bar ─────────────────────────────────────────────────
  // Rendered inline via <ChatInputBar> — see usage sites below

  // ─── Shared: Footer ────────────────────────────────────────────────────

  const statusInfo = STATUS_LABELS[idea?.status ?? 'exploring']
  const canGenerateBrief = canvas.filledSections >= 4 && !canvas.sections.questions?.some(q => q.blocking === 1)

  const isBriefed = idea?.status === 'briefed' && brief?.status === 'draft'

  const renderFooter = () => (
    <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-bg-secondary shrink-0">
      <Button variant="secondary" size="sm"
        onClick={() => { updateStatusMutation.mutate({ id: selectedIdeaId!, status: 'shelved' }); setSelectedIdeaId(null) }}>
        Shelve
      </Button>
      <div className="flex items-center gap-2">
        {isBriefed && (
          <Button variant="secondary" size="sm" onClick={handleRetractBrief}
            title="Retract brief and return to exploring">
            <Undo2 className="w-4 h-4 mr-1.5" />
            Retract Brief
          </Button>
        )}
        {!isBriefed && (
          <Button variant="primary" size="sm"
            onClick={handleGenerateBrief} disabled={!canGenerateBrief}
            title={!canGenerateBrief ? `Need 4+ sections (have ${canvas.filledSections}) and no blocking questions` : 'Generate project brief from canvas'}>
            <FileText className="w-4 h-4 mr-1.5" />
            Generate Brief
          </Button>
        )}
      </div>
    </div>
  )

  // ─── Render: Detail view ───────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      {/* Pin context menu */}
      {pinMenu && (
        <PinToCanvasMenu x={pinMenu.x} y={pinMenu.y} onPin={handleManualPin} onClose={() => setPinMenu(null)} />
      )}

      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button onClick={() => setSelectedIdeaId(null)} className="text-text-tertiary hover:text-text-primary p-1">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-semibold text-text-primary truncate flex-1">{idea?.name ?? 'Loading...'}</h2>
        {idea && (
          <Badge variant={idea.status === 'exploring' ? 'cyan' : idea.status === 'approved' ? 'green' : 'purple'} dot>
            {statusInfo?.emoji} {statusInfo?.label}
          </Badge>
        )}
        {tts.isSupported && (
          <button
            type="button"
            onClick={() => { setTtsEnabled(v => !v); if (tts.isSpeaking) tts.stop() }}
            className={`p-2 rounded-md transition-colors touch-manipulation ${ttsEnabled ? 'text-accent-cyan bg-accent-cyan/10' : 'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'}`}
            title={ttsEnabled ? 'Mute voice responses' : 'Speak responses'}
            aria-label={ttsEnabled ? 'Mute TTS' : 'Enable TTS'}
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Project awareness banner */}
      {idea?.project_id && (
        <div className="flex items-center gap-2 px-4 py-1.5 bg-accent-cyan/5 border-b border-accent-cyan/20 shrink-0">
          <span className="text-[10px] text-accent-cyan">
            📁 Active project · {latestBrief ? `Brief v${latestBrief.version} (${latestBrief.status})` : 'No brief'}
          </span>
          <button
            onClick={() => navigate(`/projects/${idea.project_id}`)}
            className="ml-auto text-[10px] text-accent-cyan hover:text-accent-cyan/80 font-medium"
          >
            View Project →
          </button>
        </div>
      )}

      {/* Mobile tab bar */}
      {!isDesktop && (
        <div className="flex border-b border-border bg-bg-secondary shrink-0">
          <button
            onClick={() => setMobileTab('chat')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors',
              mobileTab === 'chat' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
            )}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Chat
          </button>
          <button
            onClick={() => setMobileTab('canvas')}
            className={cn(
              'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors relative',
              mobileTab === 'canvas' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Canvas
            {canvas.completionPct > 0 && (
              <span className="text-[10px] text-accent-cyan">{canvas.completionPct}%</span>
            )}
          </button>
        </div>
      )}

      {/* Content */}
      {isDesktop ? (
        /* Desktop: split panel */
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Chat */}
          <div className="flex flex-col flex-1 min-w-0 border-r border-border">
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-4">
                    <MessageSquare className="w-6 h-6 text-accent-cyan" />
                  </div>
                  <p className="text-text-secondary text-sm font-medium">Start the conversation</p>
                  <p className="text-text-tertiary text-xs mt-1 max-w-xs">
                    Tell Dex about your idea. He&apos;ll guide the discussion and populate the canvas as you talk.
                  </p>
                </div>
              )}
              {messages.map(renderMessage)}
              {sending && (
                <div className="flex justify-start">
                  <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                    <span className="text-xs text-text-tertiary">Dex is thinking...</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <ChatInputBar
              value={input}
              onChange={setInput}
              onSend={handleSend}
              onVoiceSend={handleVoiceSend}
              disabled={!isConnected || sending}
              sending={sending}
              placeholder={isConnected ? undefined : 'Connect to gateway to chat…'}
              voice={voice}
            />
            {renderFooter()}
          </div>

          {/* Right: Canvas */}
          <div className="w-[380px] shrink-0 bg-bg-primary flex flex-col">
            <CanvasPanel
              canvas={canvas}
              onUpdateItem={handleUpdateCanvasItem}
              onDeleteItem={handleDeleteCanvasItem}
              onAddItem={handleAddCanvasItem}
              flashSections={flashSections}
              briefGeneratedAt={briefGeneratedAt}
            />
          </div>
        </div>
      ) : (
        /* Mobile: tabbed */
        <div className="flex flex-col flex-1 overflow-hidden">
          {mobileTab === 'chat' ? (
            <>
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {messages.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="w-12 h-12 rounded-full bg-accent-cyan/10 flex items-center justify-center mb-3">
                      <MessageSquare className="w-6 h-6 text-accent-cyan" />
                    </div>
                    <p className="text-text-secondary text-sm">What&apos;s the idea?</p>
                  </div>
                )}
                {messages.map(renderMessage)}
                {sending && (
                  <div className="flex justify-start">
                    <div className="bg-bg-tertiary border border-border rounded-xl px-4 py-3 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                      <span className="text-xs text-text-tertiary">Thinking...</span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
              <ChatInputBar
              value={input}
              onChange={setInput}
              onSend={handleSend}
              onVoiceSend={handleVoiceSend}
              disabled={!isConnected || sending}
              sending={sending}
              placeholder={isConnected ? undefined : 'Connect to gateway to chat…'}
              voice={voice}
            />
              {renderFooter()}
            </>
          ) : (
            <>
              <div className="flex-1 overflow-hidden">
                <CanvasPanel
                  canvas={canvas}
                  onUpdateItem={handleUpdateCanvasItem}
                  onDeleteItem={handleDeleteCanvasItem}
                  onAddItem={handleAddCanvasItem}
                  flashSections={flashSections}
                  compact
                  briefGeneratedAt={briefGeneratedAt}
                />
              </div>
              {renderFooter()}
            </>
          )}
        </div>
      )}
    </div>
  )
}
