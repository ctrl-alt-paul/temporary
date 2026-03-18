import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Button, Input, Badge, Skeleton } from '@/components/ui'
import { getAgents, listSessions, sendMessage, getChatHistory, abortChat } from '@/services'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { ContentBlock } from '@/types'
import { Send, StopCircle, User, Bot, Plus, ChevronDown, ChevronUp, Wrench } from 'lucide-react'

// Expandable tool call row: show tool name, expand on click to show input/result
function ToolCallBlock({ block, index }: { block: ContentBlock; index: number }) {
  const [expanded, setExpanded] = useState(false)
  const name = block.toolName ?? 'tool'
  const hasDetails = block.input !== undefined || block.result !== undefined
  const formatJson = (v: unknown) => {
    if (v === undefined || v === null) return '—'
    try {
      return typeof v === 'string' ? v : JSON.stringify(v, null, 2)
    } catch {
      return String(v)
    }
  }
  return (
    <div className="mt-2 rounded-md border border-border bg-bg-secondary/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-bg-tertiary/50 transition-colors"
      >
        <span className="flex items-center gap-2 text-accent-cyan">
          <Wrench className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="font-medium">{name}</span>
        </span>
        {hasDetails && (
          <span className="text-text-tertiary text-xs flex items-center gap-1">
            {expanded ? (
              <>
                Hide details <ChevronUp className="w-3 h-3" />
              </>
            ) : (
              <>
                Show details <ChevronDown className="w-3 h-3" />
              </>
            )}
          </span>
        )}
      </button>
      {expanded && hasDetails && (
        <div className="px-3 py-2 border-t border-border space-y-2 text-xs font-mono text-text-secondary bg-bg-primary/50">
          {block.input !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Input</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(block.input)}
              </pre>
            </div>
          )}
          {block.result !== undefined && (
            <div>
              <p className="text-text-tertiary mb-0.5">Result</p>
              <pre className="whitespace-pre-wrap break-all overflow-x-auto max-h-32 overflow-y-auto rounded p-2 bg-bg-tertiary">
                {formatJson(block.result)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function Chat() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { isConnected } = useGatewayStatus()
  const [selectedAgent, setSelectedAgent] = useState<string>(() => searchParams.get('agent') ?? '')
  const [selectedSession, setSelectedSession] = useState<string>(() => searchParams.get('session') ?? '')
  const [message, setMessage] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [currentRunId, setCurrentRunId] = useState<string>('')

  const { data: agentsData, isLoading: agentsLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: getAgents,
    enabled: isConnected,
  })

  const agents = agentsData?.agents ?? []
  const agentsError = agentsData?.error

  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({
    queryKey: ['sessions', selectedAgent],
    queryFn: () => listSessions(),
    enabled: isConnected && !!selectedAgent,
  })

  const sessions = sessionsData?.sessions ?? []

  const { data: messagesData, isLoading: messagesLoading, refetch: refetchMessages } = useQuery({
    queryKey: ['chatHistory', selectedSession],
    queryFn: () => getChatHistory(selectedSession, 50),
    enabled: isConnected && !!selectedSession,
    refetchInterval: isStreaming ? 2000 : false,
  })

  const messages = messagesData?.messages ?? []

  const sendMutation = useMutation({
    mutationFn: ({ sessionKey, message }: { sessionKey: string; message: string }) =>
      sendMessage(sessionKey, message),
    onSuccess: (data) => {
      setCurrentRunId(data.runId)
      setIsStreaming(true)
      setMessage('')
    },
  })

  const abortMutation = useMutation({
    mutationFn: ({ sessionKey, runId }: { sessionKey: string; runId: string }) =>
      abortChat(sessionKey, runId),
    onSuccess: () => {
      setIsStreaming(false)
      setCurrentRunId('')
      refetchMessages()
    },
  })

  // Apply URL params when navigating from Sessions (Resume) or on load
  useEffect(() => {
    const urlAgent = searchParams.get('agent')
    const urlSession = searchParams.get('session')
    if (urlAgent) setSelectedAgent(urlAgent)
    if (urlSession) setSelectedSession(urlSession)
  }, [searchParams])

  // Default to first agent when none selected and no URL param
  useEffect(() => {
    const urlAgent = searchParams.get('agent')
    const first = agents[0]
    if (first?.id && !selectedAgent && !urlAgent) {
      setSelectedAgent(first.id)
    }
  }, [agents, selectedAgent, searchParams])

  const agentSessions = sessions.filter((s) => s.agentId === selectedAgent)

  const updateUrl = (agent: string, session: string) => {
    const next = new URLSearchParams(searchParams)
    if (agent) next.set('agent', agent)
    else next.delete('agent')
    if (session) next.set('session', session)
    else next.delete('session')
    setSearchParams(next, { replace: true })
  }

  const handleSend = () => {
    if (!message.trim() || !selectedSession || sendMutation.isPending) return
    sendMutation.mutate({ sessionKey: selectedSession, message })
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // New chat: use session key format agent:<agentId>:<uuid> so first send creates the session
  const handleNewSession = () => {
    const newKey = selectedAgent ? `agent:${selectedAgent}:${crypto.randomUUID()}` : ''
    setSelectedSession(newKey)
    updateUrl(selectedAgent, newKey)
  }

  return (
    <PageContainer>
      <PageHeader
        title="Chat"
        description="Talk to your agents"
        actions={
          <Button variant="secondary" size="sm" onClick={handleNewSession}>
            <Plus className="w-4 h-4" />
            New Chat
          </Button>
        }
      />

      <div className="flex gap-6 h-[calc(100vh-180px)]">
        <div className="w-64 flex-shrink-0 space-y-4">
          <Card>
            <CardContent className="p-3">
              <label className="text-xs text-text-tertiary mb-2 block">Agent</label>
              {agentsLoading ? (
                <Skeleton variant="text" />
              ) : agentsError ? (
                <p className="text-xs text-accent-red">Could not load agents. Check your connection.</p>
              ) : (
                <select
                  value={selectedAgent}
                  onChange={(e) => {
                    const v = e.target.value
                    setSelectedAgent(v)
                    setSelectedSession('')
                    updateUrl(v, '')
                  }}
                  className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
                >
                  {agents.map((agent) => (
                    <option key={agent.id ?? agent.name} value={agent.id ?? ''}>
                      {agent.name ?? 'Unnamed'}
                    </option>
                  ))}
                </select>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3">
              <label className="text-xs text-text-tertiary mb-2 block">Conversations</label>
              {sessionsLoading ? (
                <Skeleton variant="text" />
              ) : sessionsData?.error ? (
                <p className="text-xs text-accent-red">Could not load conversations. Check your connection.</p>
              ) : agentSessions.length === 0 ? (
                <p className="text-xs text-text-tertiary">No conversations yet. Click <strong>New chat</strong> above to start.</p>
              ) : (
                <div className="space-y-1">
                  {agentSessions.slice(0, 10).map((session) => (
                    <button
                      key={session.key}
                      onClick={() => {
                        setSelectedSession(session.key)
                        updateUrl(selectedAgent, session.key)
                      }}
                      className={`w-full text-left px-3 py-2 rounded-md text-sm transition-colors ${
                        selectedSession === session.key
                          ? 'bg-bg-tertiary text-text-primary'
                          : 'text-text-secondary hover:bg-bg-tertiary/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="truncate">{session.channel}</span>
                        <Badge variant={session.status === 'active' ? 'success' : 'default'}>
                          {session.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-text-tertiary mt-1">
                        {new Date(session.updatedAt).toLocaleDateString()}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex-1 flex flex-col">
          <Card className="flex-1 flex flex-col">
            <div className="flex-1 overflow-auto p-4 space-y-4">
              {!selectedSession ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-text-tertiary">Select a conversation or click <strong>New chat</strong> to begin.</p>
                </div>
              ) : messagesLoading ? (
                <div className="space-y-4">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="flex gap-3">
                      <Skeleton variant="circular" width={32} height={32} />
                      <Skeleton variant="rectangular" width="60%" height={40} />
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-text-tertiary">Start a conversation — type a message below and send.</p>
                </div>
              ) : (
                messages.map((msg, i) => (
                  <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    <div className={`p-2 rounded-lg flex-shrink-0 ${msg.role === 'user' ? 'bg-accent-cyan/20' : 'bg-bg-tertiary'}`}>
                      {msg.role === 'user' ? (
                        <User className="w-4 h-4 text-accent-cyan" />
                      ) : (
                        <Bot className="w-4 h-4 text-accent-purple" />
                      )}
                    </div>
                    <div className={`flex-1 min-w-0 max-w-[70%] ${msg.role === 'user' ? 'text-right' : ''}`}>
                      <div
                        className={`inline-block text-left px-4 py-2 rounded-lg ${
                          msg.role === 'user'
                            ? 'bg-accent-cyan text-bg-primary'
                            : 'bg-bg-tertiary text-text-primary'
                        }`}
                      >
                        {Array.isArray(msg.content) ? msg.content.map((block, j) => {
                          if (block.type === 'tool_call') {
                            return <ToolCallBlock key={j} block={block} index={j} />
                          }
                          if (block.type === 'image' && block.data) {
                            return (
                              <div key={j} className="mt-1">
                                <img src={block.data} alt="" className="max-w-full rounded max-h-48 object-contain" />
                              </div>
                            )
                          }
                          const text = block.text ?? ''
                          return text ? <p key={j} className="text-sm whitespace-pre-wrap break-words">{text}</p> : null
                        }) : (
                          <p className="text-sm">{String(msg.content ?? '')}</p>
                        )}
                      </div>
                      <p className="text-xs text-text-tertiary mt-1">
                        {new Date(msg.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-border">
              <div className="flex gap-2">
                <Input
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Type a message..."
                  disabled={!selectedSession || isStreaming}
                />
                {isStreaming ? (
                  <Button
                    variant="danger"
                    onClick={() => abortMutation.mutate({ sessionKey: selectedSession, runId: currentRunId })}
                  >
                    <StopCircle className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button onClick={handleSend} disabled={!selectedSession || !message.trim()}>
                    <Send className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </PageContainer>
  )
}
