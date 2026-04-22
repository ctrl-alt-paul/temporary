/**
 * Scheduling block of the General pill.
 * Writes via PUT /api/projects/:id/scheduling (DexAuthorityService wrapper).
 * @module features/project/settings/sections/general/SchedulingBlock
 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { updateProjectScheduling, type ProjectScheduling } from '@/services/DexAuthorityService'
import { SettingRow, SettingSection } from '@/features/dex/settings/SettingRow'

interface Props {
  projectId: string
  initial: ProjectScheduling
  onSaved: () => void
}

export function SchedulingBlock({ projectId, initial, onSaved }: Props) {
  const [draft, setDraft] = useState<ProjectScheduling>(initial)
  useEffect(() => {
    setDraft(initial)
  }, [initial.reschedule_buffer_min, initial.max_reschedule_attempts, initial.scheduling_slot_min])

  const save = useMutation({
    mutationFn: (patch: Partial<ProjectScheduling>) => updateProjectScheduling(projectId, patch),
    onSuccess: (res) => {
      setDraft(res.scheduling)
      onSaved()
    },
  })

  const dirty = useMemo(
    () =>
      draft.reschedule_buffer_min !== initial.reschedule_buffer_min ||
      draft.max_reschedule_attempts !== initial.max_reschedule_attempts ||
      draft.scheduling_slot_min !== initial.scheduling_slot_min,
    [draft, initial],
  )

  const handleSave = () => {
    const patch: Partial<ProjectScheduling> = {}
    if (draft.reschedule_buffer_min !== initial.reschedule_buffer_min) patch.reschedule_buffer_min = draft.reschedule_buffer_min
    if (draft.max_reschedule_attempts !== initial.max_reschedule_attempts) patch.max_reschedule_attempts = draft.max_reschedule_attempts
    if (draft.scheduling_slot_min !== initial.scheduling_slot_min) patch.scheduling_slot_min = draft.scheduling_slot_min
    if (Object.keys(patch).length === 0) return
    save.mutate(patch)
  }

  return (
    <SettingSection title="Scheduling">
      <SettingRow
        label="Reschedule buffer (min)"
        description="When a task's scheduled slot is in the past, wait this long before retrying."
      >
        <input
          type="number"
          min={1}
          max={1440}
          value={draft.reschedule_buffer_min}
          onChange={e => setDraft(d => ({ ...d, reschedule_buffer_min: Math.max(1, Math.min(1440, parseInt(e.target.value) || 30)) }))}
          className="w-24 min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
        />
      </SettingRow>
      <SettingRow
        label="Max reschedule attempts"
        description="After this many missed slots, pause the task and alert CEO."
      >
        <input
          type="number"
          min={0}
          max={10}
          value={draft.max_reschedule_attempts}
          onChange={e => setDraft(d => ({ ...d, max_reschedule_attempts: Math.max(0, Math.min(10, parseInt(e.target.value) || 0)) }))}
          className="w-24 min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
        />
      </SettingRow>
      <SettingRow
        label="Scheduling slot (min, optional)"
        description="Calendar slot size for this project. Blank = inherit global default."
      >
        <input
          type="number"
          min={5}
          max={1440}
          placeholder="default"
          value={draft.scheduling_slot_min ?? ''}
          onChange={e => {
            const raw = e.target.value.trim()
            if (raw === '') return setDraft(d => ({ ...d, scheduling_slot_min: null }))
            const parsed = parseInt(raw, 10)
            if (Number.isInteger(parsed) && parsed >= 5 && parsed <= 1440) {
              setDraft(d => ({ ...d, scheduling_slot_min: parsed }))
            }
          }}
          className="w-24 min-h-[36px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
        />
      </SettingRow>
      <div className="flex items-center justify-end gap-2 pt-1">
        {save.isSuccess && !dirty && (
          <span className="text-[10px] text-accent-green inline-flex items-center gap-1">
            <Check className="w-3 h-3" /> Saved
          </span>
        )}
        {save.isError && (
          <span className="text-[10px] text-accent-red">{(save.error as Error).message}</span>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || save.isPending}
          className={cn(
            'text-[11px] px-3 py-1 rounded-md font-medium transition-colors border min-h-[30px]',
            dirty && !save.isPending
              ? 'bg-accent-cyan/10 border-accent-cyan/40 text-accent-cyan hover:bg-accent-cyan/20'
              : 'border-border bg-bg-tertiary text-text-tertiary cursor-not-allowed',
          )}
        >
          {save.isPending ? 'Saving…' : 'Save scheduling'}
        </button>
      </div>
    </SettingSection>
  )
}
