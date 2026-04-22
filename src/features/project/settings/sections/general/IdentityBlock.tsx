/**
 * Identity block of the General pill — name + stage + archive + status.
 * @module features/project/settings/sections/general/IdentityBlock
 */
import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  updatePipelineProject, archiveProject, unarchiveProject,
} from '@/services/ProjectService'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'

interface Props {
  projectId: string
  name: string
  stage: string
  status: string
  archivedAt: string | null
  onChanged: () => void
}

export function IdentityBlock({ projectId, name, stage, status, archivedAt, onChanged }: Props) {
  const [draft, setDraft] = useState(name)
  useEffect(() => { setDraft(name) }, [name])

  const rename = useMutation({
    mutationFn: (nextName: string) => updatePipelineProject(projectId, { name: nextName }),
    onSuccess: onChanged,
  })
  const archive = useMutation({ mutationFn: () => archiveProject(projectId), onSuccess: onChanged })
  const unarchive = useMutation({ mutationFn: () => unarchiveProject(projectId), onSuccess: onChanged })

  return (
    <SettingSection title="Identity">
      <SettingRow
        label="Project name"
        description="Rename; propagates to chat, breadcrumbs, and reports."
        controlClassName="w-96"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={() => { if (draft !== name && draft.trim()) rename.mutate(draft.trim()) }}
            className="flex-1 min-h-[36px] bg-bg-tertiary border border-border rounded-md px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-accent-cyan/50"
          />
          {rename.isPending && <Loader2 className="w-3 h-3 animate-spin text-text-tertiary" />}
        </div>
      </SettingRow>
      <SettingRow label="Current stage" description="Read-only. Progresses via pipeline gates.">
        <span className="text-xs font-mono text-accent-cyan">{stage}</span>
      </SettingRow>
      <SettingRow
        label="Archive state"
        description={archivedAt ? 'Project is archived. Unarchive to resume work.' : 'Active. Archive when work is complete or paused indefinitely.'}
      >
        <button
          type="button"
          onClick={() => (archivedAt ? unarchive.mutate() : archive.mutate())}
          disabled={archive.isPending || unarchive.isPending}
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors',
            archivedAt
              ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20'
              : 'border-accent-amber/30 bg-accent-amber/5 text-accent-amber hover:bg-accent-amber/10',
          )}
        >
          {archive.isPending || unarchive.isPending ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : archivedAt ? (
            <ArchiveRestore className="w-3 h-3" />
          ) : (
            <Archive className="w-3 h-3" />
          )}
          {archivedAt ? 'Unarchive' : 'Archive'}
        </button>
      </SettingRow>
      <SettingRow label="Status" description="Runtime state for dispatch and scheduling.">
        <span className="text-xs font-mono text-text-secondary">{status}</span>
      </SettingRow>
    </SettingSection>
  )
}
