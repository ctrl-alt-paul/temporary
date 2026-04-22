/**
 * PresetBar — sticky row of 4 workflow-preset buttons at the top of the
 * ProjectSettingsPanel. Clicking a button opens the preview-diff modal
 * loaded with that preset; the modal handles the actual apply + cache
 * invalidation.
 *
 * Spec: docs/dex/phase-2-projects-settings/04-presets.md §UI flow;
 *       02-panel-architecture.md:22 (sticky top).
 * @module features/project/settings/presets/PresetBar
 */
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { PRESET_LABELS, PRESET_ORDER, type PresetName } from '@/services/PresetService'
import { PresetDiffModal } from './PresetDiffModal'

interface Props {
  projectId: string
}

const BUTTON_COLORS: Record<PresetName, string> = {
  production: 'border-accent-amber/30 text-accent-amber hover:bg-accent-amber/10',
  smoke: 'border-accent-cyan/30 text-accent-cyan hover:bg-accent-cyan/10',
  background: 'border-accent-green/30 text-accent-green hover:bg-accent-green/10',
  'off-hours': 'border-accent-purple/30 text-accent-purple hover:bg-accent-purple/10',
}

export function PresetBar({ projectId }: Props) {
  const [activePreset, setActivePreset] = useState<PresetName | null>(null)

  return (
    <>
      <div className="shrink-0 flex items-center gap-2 px-1 py-2 border-b border-border/50 flex-wrap">
        <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium shrink-0">Presets</span>
        {PRESET_ORDER.map(name => {
          const { title, subtitle } = PRESET_LABELS[name]
          return (
            <button
              key={name}
              type="button"
              onClick={() => setActivePreset(name)}
              title={subtitle}
              className={cn(
                'text-left px-3 py-1.5 rounded-md border text-[11px] font-medium transition-colors min-h-[36px] flex flex-col justify-center',
                BUTTON_COLORS[name],
              )}
            >
              <span>{title}</span>
              <span className="text-[9px] font-normal opacity-70 leading-tight">{subtitle}</span>
            </button>
          )
        })}
      </div>
      {activePreset && (
        <PresetDiffModal
          projectId={projectId}
          preset={activePreset}
          onClose={() => setActivePreset(null)}
        />
      )}
    </>
  )
}
