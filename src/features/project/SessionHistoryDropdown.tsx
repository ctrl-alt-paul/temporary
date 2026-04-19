/**
 * @module components/project/SessionHistoryDropdown
 * Dropdown listing this project's chat sessions — active + archived —
 * so CEO can switch between them. Previously filtered to archived only,
 * which hid proposal-approval sessions (created as active) and meant
 * CEO had no way to navigate between multiple open conversations.
 */
import { useState, useEffect } from 'react'
import { Clock, X as XIcon, Check } from 'lucide-react'
import { formatDate } from '@/services/dateTimeFormat'
import { cn } from '@/lib/utils'
import type { ProjectChatSession } from '@/services/ProjectChatService'

/** Session history dropdown for project chat — shows all sessions, active first. */
export function SessionHistoryDropdown({
  sessions,
  activeSessionId,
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

  // Order: active sessions first (newest first), then archived (newest first).
  const active = sessions.filter(s => s.status === 'active')
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
  const archived = sessions.filter(s => s.status === 'archived')
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
  const total = active.length + archived.length

  return (
    <div className="session-history-dropdown absolute right-0 top-full mt-1 z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-80 max-h-96 overflow-y-auto">
      <div className="px-3 py-1.5 text-[10px] text-text-tertiary font-medium uppercase tracking-wider">
        Sessions ({total})
      </div>
      {total === 0 && (
        <div className="px-3 py-3 text-xs text-text-tertiary text-center">No sessions yet</div>
      )}
      {active.length > 0 && (
        <div className="px-3 py-1 text-[9px] text-text-tertiary uppercase tracking-wider border-b border-border/40">
          Active
        </div>
      )}
      {active.map(s => (
        <SessionRow
          key={s.id}
          session={s}
          isCurrent={s.id === activeSessionId}
          confirmDeleteId={confirmDeleteId}
          setConfirmDeleteId={setConfirmDeleteId}
          onViewSession={onViewSession}
          onDeleteSession={onDeleteSession}
        />
      ))}
      {archived.length > 0 && (
        <div className="px-3 py-1 mt-1 text-[9px] text-text-tertiary uppercase tracking-wider border-b border-border/40">
          Archived
        </div>
      )}
      {archived.map(s => (
        <SessionRow
          key={s.id}
          session={s}
          isCurrent={s.id === activeSessionId}
          confirmDeleteId={confirmDeleteId}
          setConfirmDeleteId={setConfirmDeleteId}
          onViewSession={onViewSession}
          onDeleteSession={onDeleteSession}
        />
      ))}
    </div>
  )
}

function SessionRow({
  session: s,
  isCurrent,
  confirmDeleteId,
  setConfirmDeleteId,
  onViewSession,
  onDeleteSession,
}: {
  session: ProjectChatSession
  isCurrent: boolean
  confirmDeleteId: string | null
  setConfirmDeleteId: (id: string | null) => void
  onViewSession: (sessionId: string) => void
  onDeleteSession: (sessionId: string) => void
}) {
  return (
    <div className="group relative">
      <button
        onClick={() => onViewSession(s.id)}
        className={cn(
          'w-full px-3 py-2 text-left hover:bg-bg-hover transition-colors',
          isCurrent && 'bg-accent-cyan/[0.08]',
        )}
      >
        <div className="flex items-center gap-2">
          {isCurrent
            ? <Check className="w-3 h-3 text-accent-cyan shrink-0" />
            : <Clock className="w-3 h-3 text-text-tertiary shrink-0" />}
          <span className={cn('text-xs font-medium truncate flex-1', isCurrent ? 'text-accent-cyan' : 'text-text-primary')}>
            {s.title || 'Untitled session'}
          </span>
          {s.session_type && s.session_type !== 'chat' && (
            <span className="text-[9px] text-text-tertiary bg-bg-tertiary px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0">
              {s.session_type.replace(/_/g, ' ')}
            </span>
          )}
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
  )
}
