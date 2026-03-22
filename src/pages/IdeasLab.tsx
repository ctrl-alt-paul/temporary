/**
 * Ideas Lab — the most important page in Project Studio.
 * Split panel: conversation (left) + canvas (right).
 * List view when no idea is selected.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ArrowLeft, Send, Loader2, FileText, Pin } from 'lucide-react'
import { cn } from '@/lib/utils'
import { IdeasList } from '@/components/ideas/IdeasList'
import { CanvasPanel } from '@/components/ideas/CanvasPanel'
import {
  listIdeas, createIdea, getIdea, updateIdea, deleteIdea,
  addMessage, addCanvasItem, updateCanvasItem, deleteCanvasItem,
  getPromptState, parseExtractions, generateBrief,
  STATUS_LABELS,
} from '@/services/IdeasService'
import type { CanvasState } from '@/services/IdeasService'
import { sendMessage, getChatHistory } from '@/services/ChatService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'

/** Wait for an assistant response to appear in chat history after sending */
async function waitForAssistantResponse(
  sessionKey: string,
  afterCount: number,
  timeoutMs: number = 120000,
  pollMs: number = 1500,
): Promise<string | null> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const { messages } = await getChatHistory(sessionKey, 50)
    if (messages.length > afterCount) {
      // Find the latest assistant message
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'assistant') {
          const textBlocks = messages[i].content.filter(b => b.type === 'text' && b.text)
          if (textBlocks.length > 0) {
            return textBlocks.map(b => b.text).join('\n')
          }
        }
      }
    }
    await new Promise(r => setTimeout(r, pollMs))
  }
  return null
}

export default function IdeasLab() {
  const queryClient = useQueryClient()
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [flashSections, setFlashSections] = useState<Set<string>>(new Set())
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { isConnected } = useGatewayStatus()

  // ─── Queries ───────────────────────────────────────────────────────────

  const ideasQuery = useQuery({
    queryKey: ['ideas'],
    queryFn: listIdeas,
  })

  const ideaQuery = useQuery({
    queryKey: ['idea', selectedIdeaId],
    queryFn: () => getIdea(selectedIdeaId!),
    enabled: !!selectedIdeaId,
  })

  const idea = ideaQuery.data?.idea ?? null
  const messages = ideaQuery.data?.messages ?? []
  const canvas: CanvasState = ideaQuery.data?.canvas ?? {
    sections: { problem: [], users: [], features: [], tech: [], constraints: [], risks: [], metrics: [], decisions: [], questions: [] },
    completionPct: 0, filledSections: 0, totalSections: 9,
  }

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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
    },
  })

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => updateIdea(id, { status: status as any }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ideas'] })
    },
  })

  // ─── Scroll to bottom on new messages ──────────────────────────────────

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  // ─── Flash effect for canvas sections ──────────────────────────────────

  const flashSection = useCallback((sections: string[]) => {
    setFlashSections(new Set(sections))
    setTimeout(() => setFlashSections(new Set()), 1500)
  }, [])

  // ─── Send message ─────────────────────────────────────────────────────

  const handleSend = async () => {
    if (!input.trim() || !selectedIdeaId || sending || !isConnected) return

    const userText = input.trim()
    setInput('')
    setSending(true)

    try {
      // 1. Save user message to our DB
      await addMessage(selectedIdeaId, 'user', userText)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })

      // 2. Get current canvas state for system prompt
      const { systemPrompt } = await getPromptState(selectedIdeaId)

      // 3. Build the message with system prompt context prepended
      // We use the OpenClaw chat.send with a session key unique to this idea
      const sessionKey = `ideas-lab:${selectedIdeaId}`
      const fullMessage = `${systemPrompt}\n\n---\n\nCEO:\n${userText}`

      // 4. Get pre-send message count
      const { messages: preSendMessages } = await getChatHistory(sessionKey, 50)
      const preSendCount = preSendMessages.length

      // 5. Send via gateway
      const { error } = await sendMessage(sessionKey, fullMessage)
      if (error) throw new Error(error.message)

      // 6. Wait for assistant response
      const assistantText = await waitForAssistantResponse(sessionKey, preSendCount)

      if (!assistantText) {
        await addMessage(selectedIdeaId, 'assistant', '⚠️ No response received. The agent may still be processing.')
        queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
        return
      }

      // 7. Parse canvas extractions from response
      const { displayText, extractions } = await parseExtractions(assistantText)

      // 8. Save assistant message (display text only)
      const savedMsg = await addMessage(selectedIdeaId, 'assistant', displayText, {
        extractions: extractions.length > 0 ? extractions : undefined,
      })

      // 9. Apply extractions to canvas
      const flashedSections: string[] = []
      for (const ext of extractions) {
        if (ext.action === 'add') {
          await addCanvasItem(selectedIdeaId, {
            section: ext.section,
            content: ext.content,
            priority: ext.priority || undefined,
            severity: ext.severity || undefined,
            blocking: ext.blocking,
            rationale: ext.rationale || undefined,
            sourceMessageId: savedMsg.id,
          })
          flashedSections.push(ext.section)
        }
        // TODO: handle update and remove actions
      }

      if (flashedSections.length > 0) {
        flashSection(flashedSections)
      }

      // 10. Refresh idea data
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })

    } catch (err) {
      console.error('[IdeasLab] Send failed:', err)
      await addMessage(selectedIdeaId, 'assistant', `⚠️ Error: ${(err as Error).message}`)
      queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
    } finally {
      setSending(false)
    }
  }

  // ─── Canvas item operations ────────────────────────────────────────────

  const handleUpdateCanvasItem = async (itemId: string, updates: any) => {
    if (!selectedIdeaId) return
    await updateCanvasItem(selectedIdeaId, itemId, updates)
    queryClient.invalidateQueries({ queryKey: ['idea', selectedIdeaId] })
  }

  const handleDeleteCanvasItem = async (itemId: string) => {
    if (!selectedIdeaId) return
    await deleteCanvasItem(selectedIdeaId, itemId)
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

  // ─── Render: List view ────────────────────────────────────────────────

  if (!selectedIdeaId) {
    return (
      <PageContainer>
        <PageHeader
          title="Ideas Lab"
          description="Explore, debate, and refine product ideas"
        />
        <IdeasList
          ideas={ideasQuery.data ?? []}
          onSelect={(idea) => setSelectedIdeaId(idea.id)}
          onCreate={(name) => createMutation.mutate(name)}
          onDelete={(id) => deleteMutation.mutate(id)}
          onUpdateStatus={(id, status) => updateStatusMutation.mutate({ id, status })}
        />
      </PageContainer>
    )
  }

  // ─── Render: Idea detail (split panel) ────────────────────────────────

  const statusInfo = STATUS_LABELS[idea?.status ?? 'exploring']
  const canGenerateBrief = canvas.filledSections >= 4 && !canvas.sections.questions?.some(q => q.blocking === 1)

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button
          onClick={() => setSelectedIdeaId(null)}
          className="text-text-tertiary hover:text-text-primary"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-semibold text-text-primary truncate flex-1">
          {idea?.name ?? 'Loading...'}
        </h2>
        {idea && (
          <Badge variant={idea.status === 'exploring' ? 'cyan' : idea.status === 'approved' ? 'green' : 'purple'} dot>
            {statusInfo?.emoji} {statusInfo?.label}
          </Badge>
        )}
      </div>

      {/* Split panel */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Chat */}
        <div className="flex flex-col flex-1 min-w-0 border-r border-border">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {messages.length === 0 && (
              <div className="text-center py-12">
                <p className="text-text-tertiary text-sm">Start the conversation. What&apos;s the idea?</p>
                <p className="text-text-tertiary text-xs mt-1">Dex will guide the discussion and populate the canvas.</p>
              </div>
            )}
            {messages.map((msg) => {
              const isUser = msg.role === 'user'
              const meta = msg.meta_json ? JSON.parse(msg.meta_json) : null
              const hasExtractions = meta?.extractions?.length > 0

              return (
                <div key={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[85%] rounded-lg px-3 py-2 text-sm',
                      isUser
                        ? 'bg-accent-cyan/10 text-text-primary'
                        : 'bg-bg-tertiary text-text-secondary'
                    )}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    {hasExtractions && (
                      <div className="flex items-center gap-1 mt-1.5 text-[10px] text-accent-cyan">
                        <Pin className="w-3 h-3" />
                        {meta.extractions.length} item{meta.extractions.length > 1 ? 's' : ''} captured
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            {sending && (
              <div className="flex justify-start">
                <div className="bg-bg-tertiary rounded-lg px-3 py-2">
                  <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="border-t border-border px-4 py-3 shrink-0">
            <div className="flex gap-2">
              <textarea
                ref={textareaRef}
                className="flex-1 bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-tertiary resize-none focus:border-accent-cyan focus:outline-none"
                placeholder={isConnected ? "What's on your mind?" : "Connect to gateway to chat..."}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                disabled={!isConnected || sending}
              />
              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSend}
                  disabled={!input.trim() || sending || !isConnected}
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </Button>
              </div>
            </div>
          </div>

          {/* Footer actions */}
          <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-bg-secondary shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => updateStatusMutation.mutate({ id: selectedIdeaId!, status: 'shelved' })}
            >
              Shelve
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleGenerateBrief}
              disabled={!canGenerateBrief}
              title={!canGenerateBrief ? 'Need 4+ canvas sections and no blocking questions' : 'Generate project brief from canvas'}
            >
              <FileText className="w-4 h-4 mr-1" />
              Generate Brief
            </Button>
          </div>
        </div>

        {/* Right: Canvas */}
        <div className="w-[380px] shrink-0 bg-bg-primary hidden lg:flex flex-col">
          <CanvasPanel
            canvas={canvas}
            onUpdateItem={handleUpdateCanvasItem}
            onDeleteItem={handleDeleteCanvasItem}
            flashSections={flashSections}
          />
        </div>
      </div>
    </div>
  )
}
