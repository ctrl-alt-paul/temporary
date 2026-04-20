/**
 * Projects tab — per-project Dex governance surface in Dex HQ Settings.
 * One ProjectCard per project; the card owns all per-project state
 * (autonomy, authority overrides, tool permission overrides, scheduling).
 * Global defaults for the same actions live on the Danger Zone tab so
 * CEO has a clean bifurcation: global vs per-project.
 *
 * Spec: docs/dex/phase-e/slice-02-ui-visibility.md §5–§6.
 * @module features/dex/settings/ProjectsTab
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { fetchJson } from '@/services/apiClient'
import { listAuthorityRules } from '@/services/DexAuthorityService'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'
import { ProjectCard, type ProjectRow } from './ProjectCard'

interface DangerZoneAllowlist {
  global: Record<string, boolean>
  projects: Record<string, Record<string, boolean>>
  never_allowlistable: string[]
}

interface Props {
  settings: DexSettingsState
}

export function ProjectsTab({ settings }: Props) {
  const queryClient = useQueryClient()

  const projectsQuery = useQuery({
    queryKey: ['dex-projects-with-scheduling'],
    queryFn: () => fetchJson<{ projects: ProjectRow[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })

  const rulesQuery = useQuery({
    queryKey: ['authority-rules-all'],
    queryFn: () => listAuthorityRules(),
    staleTime: 10_000,
  })

  const allowlist = settings.get<DangerZoneAllowlist>('danger_zone_allowlist', {
    global: {},
    projects: {},
    never_allowlistable: [],
  })

  const handleAllowlistChange = async (next: DangerZoneAllowlist) => {
    await settings.set('danger_zone_allowlist', next)
  }

  if (projectsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl">
        <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
      </div>
    )
  }

  const projects = (projectsQuery.data?.projects ?? []).filter(p => p.id)
  const rules = rulesQuery.data?.rules ?? []

  if (projects.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg-tertiary/30 p-4 text-center">
        <p className="text-sm text-text-secondary">No projects yet</p>
        <p className="text-xs text-text-tertiary mt-1">Create a project in the Ideas lab, then return here to configure autonomy.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="text-xs text-text-tertiary leading-relaxed">
        Per-project autonomy, authority overrides, tool permission overrides, and scheduling.
        Global defaults for the same actions live on the <strong className="text-text-secondary">Danger Zone</strong> tab.
        For per-stage engine / model / approval tuning, use the Stage Settings link on each row —
        one source of truth, no divergence.
      </div>

      {projects.map(p => (
        <ProjectCard
          key={p.id}
          project={p}
          allRules={rules}
          allowlist={allowlist}
          onRulesChanged={() => queryClient.invalidateQueries({ queryKey: ['authority-rules-all'] })}
          onAllowlistChange={handleAllowlistChange}
          onSchedulingChanged={() => queryClient.invalidateQueries({ queryKey: ['dex-projects-with-scheduling'] })}
        />
      ))}
    </div>
  )
}
