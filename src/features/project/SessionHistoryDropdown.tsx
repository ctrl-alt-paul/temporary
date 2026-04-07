/**
 * @module components/project/SessionHistoryDropdown
 * Dropdown listing archived project chat sessions with view/delete actions.
 */
import { useState, useEffect } from 'react'
import { Clock, X as XIcon } from 'lucide-react'
import { formatDate } from '@/services/dateTimeFormat'
import type { ProjectChatSession } from '@/services/ProjectChatService'

/** Session history dropdown for project chat — shows archived sessions. */
export function SessionHistoryDropdown({
  sessions,
  activeSessionId: _activeSessionId,
  projectId: _projectId,
  onViewSession,
  onDeleteSession,
  onClose,
}: {
  sessions: ProjectChatSession[]
  activeSessionId: string | null
  projectId: string
  onViewSession: (sessionId: string) => void
  onDeleteSession: (sessionId: string) => void
  onClose: () => void
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.session-history-dropdown')) onClose()
    }
    setTimeout(() => document.addEventListener('click', handler), 0)
    return () => document.removeEventListener('click', handler)
  }, [onClose])

  const archived = sessions.filter(s => s.status === 'archived')

  return (
    <div className="session-history-dropdown absolute right-0 top-full mt-1 z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-72 max-h-80 overflow-y-auto">
      <div className="px-3 py-1.5 text-[10px] text-text-tertiary font-medium uppercase tracking-wider">
        Session History
      </div>
      {archived.length === 0 ? (
        <div className="px-3 py-3 text-xs text-text-tertiary text-center">No previous sessions</div>
      ) : (
        archived.map(s => (
          <div key={s.id} className="group relative">
            <button
              onClick={() => onViewSession(s.id)}
              className="w-full px-3 py-2 text-left hover:bg-bg-hover transition-colors"
            >
              <div className="flex items-center gap-2">
                <Clock className="w-3 h-3 text-text-tertiary shrink-0" />
                <span className="text-xs text-text-primary font-medium truncate flex-1">
                  {s.title || 'Untitled session'}
                </span>
              </div>
              {s.summary && (
                <p className="text-[10px] text-text-tertiary mt-0.5 line-clamp-2 ml-5">{s.summary}</p>
              )}
              <p className="text-[10px] text-text-tertiary/50 mt-0.5 ml-5">
                {formatDate(s.created_at)}
              </p>
            </button>
            {confirmDeleteId === s.id ? (
              <div className="absolute right-1 top-1 flex items-center gap-1 bg-bg-secondary border border-border rounded px-1.5 py-0.5">
                <span className="text-[10px] text-text-tertiary">Delete?</span>
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteSession(s.id); setConfirmDeleteId(null) }}
                  className="text-[10px] text-accent-red hover:text-accent-red/80 font-medium"
                >
                  Yes
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(null) }}
                  className="text-[10px] text-text-tertiary hover:text-text-secondary"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(s.id) }}
                className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 text-text-tertiary hover:text-accent-red transition-all p-0.5"
                title="Delete session"
              >
                <XIcon className="w-3 h-3" />
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}
