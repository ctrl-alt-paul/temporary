/**
 * @module components/project/SessionTranscriptViewer
 * Read-only viewer for archived project chat sessions with rename/delete.
 */
import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, X as XIcon, Trash2, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getSessionHistory } from '@/services/ProjectChatService'
import { AssistantMarkdown } from '@/components/chat/AssistantMarkdown'

/** Read-only session transcript viewer with rename and delete actions. */
export function SessionTranscriptViewer({
  projectId, sessionId, onBack, onDelete, onRenameSession,
}: {
  projectId: string; sessionId: string; onBack: () => void; onDelete: () => void; onRenameSession: (title: string) => void
}) {
  const queryClient = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['session-history', projectId, sessionId],
    queryFn: () => getSessionHistory(projectId, sessionId),
  })
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleInput, setTitleInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (data?.session?.title) setTitleInput(data.session.title)
  }, [data?.session?.title])

  const handleSaveTitle = () => {
    const trimmed = titleInput.trim()
    if (trimmed && trimmed !== data?.session?.title) {
      onRenameSession(trimmed)
    }
    setEditingTitle(false)
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-bg-secondary shrink-0">
        <button onClick={onBack} className="text-text-tertiary hover:text-text-primary p-1">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0">
          {editingTitle ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={titleInput}
                onChange={e => setTitleInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleSaveTitle(); if (e.key === 'Escape') setEditingTitle(false) }}
                className="flex-1 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-0.5 text-xs text-text-primary focus:border-accent-cyan focus:outline-none"
                autoFocus
              />
              <button onClick={handleSaveTitle} className="text-accent-cyan p-0.5"><Check className="w-3 h-3" /></button>
              <button onClick={() => setEditingTitle(false)} className="text-text-tertiary p-0.5"><XIcon className="w-3 h-3" /></button>
            </div>
          ) : (
            <button onClick={() => setEditingTitle(true)} className="text-left w-full group">
              <p className="text-xs font-medium text-text-primary truncate group-hover:text-accent-cyan transition-colors">
                {data?.session?.title || 'Session transcript'}
              </p>
              <p className="text-[10px] text-text-tertiary">Read-only · click to rename</p>
            </button>
          )}
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] text-text-tertiary">Delete?</span>
            <button onClick={onDelete} className="text-[10px] text-accent-red font-medium">Yes</button>
            <button onClick={() => setConfirmDelete(false)} className="text-[10px] text-text-tertiary">No</button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="text-text-tertiary hover:text-accent-red p-1 shrink-0"
            title="Delete session"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {isLoading && (
          <div className="flex justify-center py-8">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        )}
        {data?.messages?.map(msg => {
          const isUser = msg.role === 'user'
          return (
            <div key={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed opacity-70',
                  isUser
                    ? 'bg-accent-cyan/10 border border-accent-cyan/20 text-text-primary'
                    : 'bg-bg-tertiary border border-border text-text-primary'
                )}
              >
                {isUser ? (
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                ) : (
                  <AssistantMarkdown text={msg.content} variant="secondary" />
                )}
              </div>
            </div>
          )
        })}
        {data?.session?.summary && (
          <div className="mt-4 p-3 rounded-lg bg-accent-cyan/5 border border-accent-cyan/10">
            <p className="text-[10px] text-text-tertiary uppercase font-medium mb-1">Session Summary</p>
            <p className="text-xs text-text-secondary">{data.session.summary}</p>
          </div>
        )}
      </div>
    </div>
  )
}
