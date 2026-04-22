/**
 * Reports pill — per-project reports_mode selector.
 * Column stored today; Phase 3 (#012) extends gateService.js:138 to
 * consult it. NULL/any value preserves current launch→maintain-only
 * behaviour until the resolver lands.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §5.
 * @module features/project/settings/sections/ReportsSection
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Loader2, FileWarning } from 'lucide-react'
import { getProjectDetail, updatePipelineProject } from '@/services/ProjectService'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'

interface Props {
  projectId: string
}

type ReportsMode = 'final_only' | 'every_stage' | 'off'

const MODE_OPTIONS: { value: ReportsMode; label: string; desc: string }[] = [
  { value: 'final_only', label: 'Final only (today\'s default)', desc: 'One report on launch → maintain transition.' },
  { value: 'every_stage', label: 'Every stage', desc: 'Write a report on every gate advance.' },
  { value: 'off', label: 'Off', desc: 'Never write completion reports.' },
]

export function ReportsSection({ projectId }: Props) {
  const queryClient = useQueryClient()

  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const stored = ((projectQuery.data?.project as { reports_mode?: ReportsMode | null } | undefined)?.reports_mode ?? null) as ReportsMode | null

  const [draft, setDraft] = useState<ReportsMode | ''>(stored ?? '')
  useEffect(() => { setDraft(stored ?? '') }, [stored])

  const mutation = useMutation({
    mutationFn: (next: ReportsMode | null) => updatePipelineProject(projectId, { reports_mode: next } as Record<string, unknown>),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] }),
  })

  if (projectQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <SettingSection title="Per-project reports mode">
        <SettingRow
          label={<span className="inline-flex items-center gap-1.5"><FileText className="w-3 h-3 text-accent-cyan" /> Reports mode</span>}
          description="When to fire completion reports (markdown files in docs/reports/)."
          controlClassName="w-72"
        >
          <select
            value={draft}
            onChange={e => {
              const next = (e.target.value || null) as ReportsMode | null
              setDraft(next ?? '')
              mutation.mutate(next)
            }}
            disabled={mutation.isPending}
            className="w-full min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary focus:outline-none focus:border-accent-cyan/50"
          >
            <option value="">Inherit (final_only)</option>
            {MODE_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        </SettingRow>
      </SettingSection>

      <div className="rounded-md border border-accent-amber/30 bg-accent-amber/5 px-3 py-2 flex items-start gap-2 text-[10px] text-accent-amber leading-relaxed">
        <FileWarning className="w-3 h-3 shrink-0 mt-0.5" />
        <span>
          <strong>Phase 3 pending (#012).</strong> reports_mode is stored; <code>gateService.js:138</code> still
          hardcodes <code>launch → maintain</code>. Until the resolver is extended, final_only semantics remain.
        </span>
      </div>

      <div className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2 text-[10px] text-text-tertiary leading-relaxed space-y-1">
        <p><strong className="text-text-secondary">Today's behaviour:</strong></p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>Completion reports fire on <code>launch → maintain</code> only.</li>
          <li>QA round reports written per QA task regardless of this setting.</li>
          <li>Smoke-run reports land in <code>docs/smoke-reports/</code> (per L7 fix).</li>
        </ul>
      </div>
    </div>
  )
}
