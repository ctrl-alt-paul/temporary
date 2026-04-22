/**
 * Projects tab — Dex HQ Settings read-only overview (Phase 2 P2d).
 *
 * Per-project governance (autonomy, authority overrides, tool allowlist,
 * scheduling) now lives canonically on `ProjectSettingsPanel` (P2a), reached
 * from the project detail page breadcrumb or the Dex HQ chat gear icon (P2c).
 * This tab is a navigation aid — one row per project with a deep-link into
 * the panel.
 *
 * `?legacy=1` URL param renders the old `<ProjectCard>` list (editing
 * surface + per-card authority/allowlist/scheduling) as a one-click
 * rollback if the overview turns out to be missing a field CEO relies on.
 * P2e deletes both the legacy code path and `ProjectCard.tsx` itself.
 *
 * Spec: docs/dex/phase-2-projects-settings/05-migration.md §P2d;
 *       docs/dex/phase-2-projects-settings/08-implementation-slices.md §P2d.
 * @module features/dex/settings/ProjectsTab
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams, Link } from 'react-router-dom'
import { ExternalLink, Loader2 } from 'lucide-react'
import { fetchJson } from '@/services/apiClient'
import { listAuthorityRules } from '@/services/DexAuthorityService'
import { formatDateTime } from '@/services/dateTimeFormat'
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
  const [searchParams] = useSearchParams()
  const isLegacy = searchParams.get('legacy') === '1'
  const queryClient = useQueryClient()

  // Primary project list — both modes use it.
  const projectsQuery = useQuery({
    queryKey: ['dex-projects-with-scheduling'],
    queryFn: () => fetchJson<{ projects: ProjectRow[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })

  // Legacy mode needs authority rules + tool allowlist. Keep the hook calls
  // unconditional so the cache stays warm across flips between modes.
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

  if (projects.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-bg-tertiary/30 p-4 text-center">
        <p className="text-sm text-text-secondary">No projects yet</p>
        <p className="text-xs text-text-tertiary mt-1">
          Create a project in the Ideas lab, then return here to configure autonomy.
        </p>
      </div>
    )
  }

  if (isLegacy) {
    const rules = rulesQuery.data?.rules ?? []
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-accent-amber/30 bg-accent-amber/5 px-3 py-2 text-[10px] text-accent-amber leading-relaxed">
          <strong>Legacy layout.</strong> Remove <code>?legacy=1</code> from the URL to return to the overview.
          This path will be deleted at P2e — the canonical per-project surface is the Settings panel on each project's detail page.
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

  return (
    <div className="space-y-3">
      <p className="text-xs text-text-tertiary leading-relaxed">
        Per-project Dex governance now lives on each project's Settings panel.
        Open a project below to tune autonomy, authorities, tool permissions, and scheduling.
        Global defaults live on the <strong className="text-text-secondary">Danger Zone</strong> tab.
      </p>
      <div className="divide-y divide-border/50 rounded-lg border border-border bg-bg-secondary/40 overflow-hidden">
        {projects.map(p => <ProjectOverviewRow key={p.id} project={p} />)}
      </div>
      <p className="text-[10px] text-text-quaternary text-right">
        Need the old inline layout? Append <code>?legacy=1</code> to the URL.
      </p>
    </div>
  )
}

function ProjectOverviewRow({ project }: { project: ProjectRow }) {
  return (
    <div className="px-4 py-3 flex items-center gap-3 hover:bg-bg-hover/30 transition-colors">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary truncate">{project.name}</p>
        <p className="text-[10px] text-text-tertiary mt-0.5 flex items-center gap-2 flex-wrap">
          <span>
            stage <span className="text-accent-cyan">{project.stage ?? '—'}</span>
          </span>
          <span>·</span>
          <span>
            autonomy <span className="text-text-secondary">{project.dex_autonomy_mode ?? 'manual'}</span>
          </span>
          {project.updated_at && (
            <>
              <span>·</span>
              <span>updated {formatDateTime(project.updated_at)}</span>
            </>
          )}
        </p>
      </div>
      <Link
        to={`/projects/${project.id}`}
        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-accent-cyan/30 bg-accent-cyan/5 text-accent-cyan hover:bg-accent-cyan/10 text-[11px] font-medium"
        title="Open the project detail page — click the Settings button there to reach the per-project panel."
      >
        <ExternalLink className="w-3 h-3" />
        Open settings
      </Link>
    </div>
  )
}
