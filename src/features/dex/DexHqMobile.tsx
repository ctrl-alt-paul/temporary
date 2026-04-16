/**
 * Dex HQ mobile layout — single-column tabbed view (Chat | Canvas).
 * Collapsed pulse strip, projects drawer, session selector bottom sheet.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §8, docs/dex/10m-mobile.md
 * @module features/dex/DexHqMobile
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageSquare, LayoutGrid, Menu, Globe, FolderKanban, Plus, X, ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PulseStrip } from '@/features/dex/components/PulseStrip'
import { ChatPanel } from '@/features/dex/components/ChatPanel'
import { CanvasPanel } from '@/features/dex/components/CanvasPanel'
import { invokeTool } from '@/services/DexHqService'
import { fetchJson } from '@/services/apiClient'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { DexSession, DexAutonomyMode } from '@/types/dex'

interface Props {
  sessions: DexSession[]
  allSessions: DexSession[]
  activeSession: DexSession | null
  onSelectSession: (id: string) => void
  selectedProjectId: string | null
  onSelectProject: (id: string | null) => void
  onNewProjectSession: () => void
  onNewAdhocSession: (title: string) => void
  activeCanvasTab: string
  onCanvasTabChange: (tab: string) => void
  onOpenGuide?: () => void
}

export function DexHqMobile({
  sessions, allSessions: _allSessions, activeSession, onSelectSession,
  selectedProjectId, onSelectProject,
  onNewProjectSession, onNewAdhocSession,
  activeCanvasTab, onCanvasTabChange,
  onOpenGuide,
}: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [mobileTab, setMobileTab] = useState<'chat' | 'canvas'>('chat')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sessionSheetOpen, setSessionSheetOpen] = useState(false)

  const { data: projectsData } = useQuery({
    queryKey: ['dex-projects'],
    queryFn: () => fetchJson<{ projects: { id: string; name: string; dex_autonomy_mode: DexAutonomyMode }[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })
  const projects = projectsData?.projects ?? []

  const sessionLabel = activeSession?.title
    || (activeSession?.type === 'global' ? 'Global' : 'Session')

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header: pulse strip + projects drawer toggle + session selector */}
      <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 border-b border-border bg-bg-secondary">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="p-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary"
          title="Projects & Sessions"
        >
          <Menu className="w-4 h-4" />
        </button>

        <PulseStrip compact onShowCanvasTab={(tab) => { onCanvasTabChange(tab); setMobileTab('canvas') }} onOpenGuide={onOpenGuide} />

        <button
          type="button"
          onClick={() => setSessionSheetOpen(true)}
          className="ml-auto text-xs text-text-secondary truncate max-w-[120px]"
        >
          {sessionLabel}
        </button>
      </div>

      {/* Tab bar */}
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
            'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors',
            mobileTab === 'canvas' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
          )}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          Canvas
        </button>
      </div>

      {/* Content */}
      {mobileTab === 'chat' ? (
        <ChatPanel session={activeSession} className="flex-1" />
      ) : (
        <CanvasPanel
          activeTab={activeCanvasTab}
          onTabChange={onCanvasTabChange}
          selectedProjectId={selectedProjectId}
          activeSessionId={activeSession?.id}
          className="flex-1"
        />
      )}

      {/* Projects drawer (slide-down overlay) */}
      {drawerOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <div className="fixed top-0 left-0 right-0 z-50 bg-bg-secondary border-b border-border rounded-b-xl max-h-[70vh] overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <span className="text-sm font-semibold text-text-primary">Projects & Sessions</span>
              <button type="button" onClick={() => setDrawerOpen(false)} className="p-1 text-text-tertiary"><X className="w-5 h-5" /></button>
            </div>

            {/* Projects */}
            <div className="px-4 py-2">
              <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">Projects</p>
              {projects.map(p => (
                <div
                  key={p.id}
                  className={cn(
                    'flex items-center gap-2 px-2 py-2 rounded-md',
                    selectedProjectId === p.id ? 'bg-bg-tertiary' : ''
                  )}
                >
                  <button
                    type="button"
                    onClick={() => { onSelectProject(p.id); setDrawerOpen(false) }}
                    className="flex-1 text-left text-xs text-text-primary truncate"
                  >
                    {p.name}
                  </button>
                  <select
                    value={p.dex_autonomy_mode}
                    onChange={async (e) => {
                      try {
                        await invokeTool('set_autonomy_mode', { project_id: p.id, mode: e.target.value })
                        queryClient.invalidateQueries({ queryKey: ['dex-projects'] })
                      } catch { /* */ }
                    }}
                    className="text-[10px] bg-transparent border-none text-text-tertiary"
                    onClick={e => e.stopPropagation()}
                  >
                    <option value="manual">manual</option>
                    <option value="supervised">supervised</option>
                    <option value="autonomous">autonomous</option>
                    <option value="continuous">continuous</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => navigate(`/projects/${p.id}`)}
                    className="p-1 text-text-tertiary"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            {/* Sessions */}
            <div className="px-4 py-2 border-t border-border">
              <p className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">Sessions</p>
              {sessions.map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => { onSelectSession(s.id); setDrawerOpen(false) }}
                  className={cn(
                    'w-full flex items-center gap-2 px-2 py-2 rounded-md text-left',
                    activeSession?.id === s.id ? 'bg-bg-tertiary text-accent-cyan' : 'text-text-secondary'
                  )}
                >
                  {s.type === 'global' ? <Globe className="w-3.5 h-3.5 shrink-0" /> : <FolderKanban className="w-3.5 h-3.5 shrink-0" />}
                  <span className="text-xs truncate">{s.title || (s.type === 'global' ? 'Global' : 'Untitled')}</span>
                  {(s.unread ?? 0) > 0 && (
                    <span className="text-[9px] bg-accent-cyan/20 text-accent-cyan px-1.5 rounded-full ml-auto">{s.unread}</span>
                  )}
                </button>
              ))}
              {selectedProjectId ? (
                <button
                  type="button"
                  onClick={() => { onNewProjectSession(); setDrawerOpen(false) }}
                  className="w-full flex items-center gap-2 px-2 py-2 rounded-md text-text-tertiary hover:text-text-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="text-xs">New project session</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const title = prompt('Session name:')
                    if (!title?.trim()) return
                    onNewAdhocSession(title.trim())
                    setDrawerOpen(false)
                  }}
                  className="w-full flex items-center gap-2 px-2 py-2 rounded-md text-text-tertiary hover:text-text-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="text-xs">New ad-hoc</span>
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Session picker bottom sheet */}
      {sessionSheetOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setSessionSheetOpen(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-bg-secondary border-t border-border rounded-t-xl max-h-[50vh] overflow-y-auto p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-text-primary">Switch session</span>
              <button type="button" onClick={() => setSessionSheetOpen(false)} className="p-1 text-text-tertiary"><X className="w-5 h-5" /></button>
            </div>
            {sessions.map(s => (
              <button
                key={s.id}
                type="button"
                onClick={() => { onSelectSession(s.id); setSessionSheetOpen(false) }}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-2.5 rounded-md text-left min-h-[44px] touch-manipulation',
                  activeSession?.id === s.id ? 'bg-bg-tertiary text-accent-cyan' : 'text-text-secondary hover:bg-bg-tertiary/50'
                )}
              >
                {s.type === 'global' ? <Globe className="w-4 h-4 shrink-0" /> : <FolderKanban className="w-4 h-4 shrink-0" />}
                <span className="text-sm truncate">{s.title || (s.type === 'global' ? 'Global' : 'Untitled')}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
