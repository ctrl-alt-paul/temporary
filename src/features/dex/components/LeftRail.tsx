/**
 * Left rail — 240px collapsible sidebar within Dex HQ. Projects section
 * with mode dropdowns and sessions section with unread badges.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2.2, docs/dex/10f-left-rail.md
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Plus, ExternalLink, Globe, FolderKanban } from 'lucide-react'
import { InputDialog } from '@/components/ui'
import { cn } from '@/lib/utils'
import { invokeTool } from '@/services/DexHqService'
import { fetchJson } from '@/services/apiClient'
import type { DexSession, DexAutonomyMode } from '@/types/dex'

const MODE_COLORS: Record<DexAutonomyMode, string> = {
  manual: 'text-text-tertiary',
  supervised: 'text-accent-amber',
  autonomous: 'text-accent-cyan',
  continuous: 'text-accent-green',
}

interface ProjectRow {
  id: string
  name: string
  colour: string | null
  dex_autonomy_mode: DexAutonomyMode
}

interface Props {
  sessions: DexSession[]
  activeSessionId: string | null
  onSelectSession: (id: string) => void
  selectedProjectId: string | null
  onSelectProject: (id: string | null) => void
  onNewProjectSession: () => void
  onNewAdhocSession: (title: string) => void
  collapsed: boolean
  onToggleCollapse: () => void
}

export function LeftRail({
  sessions, activeSessionId, onSelectSession,
  selectedProjectId, onSelectProject,
  onNewProjectSession, onNewAdhocSession,
  collapsed, onToggleCollapse,
}: Props) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [showNewAdhoc, setShowNewAdhoc] = useState(false)

  const { data: projectsData } = useQuery({
    queryKey: ['dex-projects'],
    queryFn: () => fetchJson<{ projects: ProjectRow[] }>('/dex/read/projects'),
    refetchInterval: 30_000,
  })

  const projects = projectsData?.projects ?? []

  const handleModeChange = async (projectId: string, mode: DexAutonomyMode) => {
    try {
      await invokeTool('set_autonomy_mode', { project_id: projectId, mode }, { actor: 'ceo' })
      queryClient.invalidateQueries({ queryKey: ['dex-projects'] })
    } catch (err) {
      console.error('[LeftRail] Mode change failed:', err)
    }
  }

  const handleNewAdhoc = (title: string) => {
    onNewAdhocSession(title)
    setShowNewAdhoc(false)
  }

  // Session icon based on type
  const sessionIcon = (s: DexSession) => {
    if (s.type === 'global') return <Globe className="w-3.5 h-3.5 text-accent-cyan shrink-0" />
    if (s.type === 'project') return <FolderKanban className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
    return null
  }

  return (
    <>
      <div
        className={cn(
          'shrink-0 border-r border-border bg-bg-secondary flex flex-col h-full transition-all duration-200 overflow-hidden',
          collapsed ? 'w-14' : 'w-60'
        )}
      >
        {/* Projects section */}
        <div className="px-2 pt-3 pb-1">
          {!collapsed && <h3 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider px-2 mb-1">Projects</h3>}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 space-y-0.5">
          {projects.map(proj => (
            <div
              key={proj.id}
              className={cn(
                'group rounded-md transition-colors',
                selectedProjectId === proj.id ? 'bg-bg-tertiary border-l-2 border-accent-cyan' : 'hover:bg-bg-tertiary/50'
              )}
            >
              <button
                type="button"
                onClick={() => onSelectProject(selectedProjectId === proj.id ? null : proj.id)}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-left"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: proj.colour || 'var(--color-text-tertiary)' }}
                />
                {!collapsed && (
                  <span className="text-xs text-text-primary truncate flex-1">{proj.name}</span>
                )}
              </button>
              {!collapsed && (
                <div className="flex items-center gap-1 px-2 pb-1.5">
                  <select
                    value={proj.dex_autonomy_mode}
                    onChange={e => handleModeChange(proj.id, e.target.value as DexAutonomyMode)}
                    className={cn(
                      'text-[10px] bg-transparent border-none cursor-pointer focus:outline-none',
                      MODE_COLORS[proj.dex_autonomy_mode]
                    )}
                    onClick={e => e.stopPropagation()}
                  >
                    <option value="manual">manual</option>
                    <option value="supervised">supervised</option>
                    <option value="autonomous">autonomous</option>
                    <option value="continuous">continuous</option>
                  </select>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); navigate(`/projects/${proj.id}`) }}
                    className="ml-auto p-0.5 rounded text-text-tertiary hover:text-text-primary opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Open project"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Sessions section — filtered by project context */}
        <div className="border-t border-border px-2 pt-2 pb-1">
          {!collapsed && (
            <h3 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider px-2 mb-1">
              {selectedProjectId ? 'Project sessions' : 'Sessions'}
            </h3>
          )}
        </div>
        <div className="overflow-y-auto px-2 space-y-0.5 pb-2 max-h-[40%]">
          {sessions.map(s => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectSession(s.id)}
              className={cn(
                'w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors',
                activeSessionId === s.id
                  ? 'bg-bg-tertiary text-accent-cyan'
                  : 'text-text-secondary hover:bg-bg-tertiary/50'
              )}
            >
              {sessionIcon(s)}
              {collapsed ? (
                <span className="text-[10px] font-medium">{(s.title || s.type)[0].toUpperCase()}</span>
              ) : (
                <>
                  <span className="text-xs truncate flex-1">{s.title || (s.type === 'global' ? 'Global' : 'Untitled')}</span>
                  {(s.unread ?? 0) > 0 && (
                    <span className="text-[9px] bg-accent-cyan/20 text-accent-cyan px-1.5 rounded-full font-medium">
                      {s.unread}
                    </span>
                  )}
                </>
              )}
            </button>
          ))}
          {selectedProjectId ? (
            <button
              type="button"
              onClick={onNewProjectSession}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span className="text-xs">New session</span>}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewAdhoc(true)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span className="text-xs">New ad-hoc</span>}
            </button>
          )}
        </div>

        {/* Collapse toggle */}
        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            {!collapsed && <span className="text-xs">Collapse</span>}
          </button>
        </div>
      </div>

      <InputDialog
        open={showNewAdhoc}
        title="New ad-hoc session"
        placeholder="Q3 planning, debug auth issue..."
        onSubmit={handleNewAdhoc}
        onCancel={() => setShowNewAdhoc(false)}
      />
    </>
  )
}
