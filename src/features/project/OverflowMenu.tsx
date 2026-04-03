/**
 * @module components/project/OverflowMenu
 * Three-dot overflow menu for ProjectChat — new session, history, analyse.
 */
import { useEffect } from 'react'
import { Plus, History, Search } from 'lucide-react'

/** Overflow menu with click-outside-to-close behaviour. */
export function OverflowMenu({
  onNewSession,
  onShowHistory,
  onAnalyse,
  hasPath,
  onClose,
}: {
  onNewSession: () => void
  onShowHistory: () => void
  onAnalyse: () => void
  hasPath: boolean
  onClose: () => void
}) {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.overflow-menu')) onClose()
    }
    setTimeout(() => document.addEventListener('click', handler), 0)
    return () => document.removeEventListener('click', handler)
  }, [onClose])

  return (
    <div className="overflow-menu absolute right-0 top-full mt-1 z-50 bg-bg-secondary border border-border rounded-lg shadow-lg py-1 w-44">
      <button
        onClick={() => { onNewSession(); onClose() }}
        className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
      >
        <Plus className="w-3.5 h-3.5" /> New Session
      </button>
      <button
        onClick={() => { onShowHistory(); onClose() }}
        className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
      >
        <History className="w-3.5 h-3.5" /> Session History
      </button>
      {hasPath && (
        <button
          onClick={() => { onAnalyse(); onClose() }}
          className="w-full px-3 py-2 text-xs text-text-primary hover:bg-bg-hover text-left flex items-center gap-2"
        >
          <Search className="w-3.5 h-3.5" /> Analyse Codebase
        </button>
      )}
    </div>
  )
}
