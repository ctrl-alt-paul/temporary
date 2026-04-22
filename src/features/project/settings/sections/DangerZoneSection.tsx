/**
 * Danger zone pill — per-project tool allowlist overrides for danger_zone
 * tools. Renders the shared ToolPermissionsSection (flush variant) that
 * also powers the Dex HQ Projects tab card, backed by useDexSettings.
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §7.
 * @module features/project/settings/sections/DangerZoneSection
 */
import { Loader2, ShieldOff } from 'lucide-react'
import { useDexSettings } from '@/features/dex/hooks/useDexSettings'
import {
  ToolPermissionsSection,
  type DangerZoneAllowlist,
} from '@/features/dex/settings/ToolPermissionsSection'
import { SettingSection } from '@/features/dex/settings/SettingRow'

interface Props {
  projectId: string
}

export function DangerZoneSection({ projectId }: Props) {
  const settings = useDexSettings()

  if (settings.isLoading) {
    return (
      <div className="flex items-center justify-center py-xl text-text-tertiary text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading…</span>
      </div>
    )
  }

  const allowlist = settings.get<DangerZoneAllowlist>('danger_zone_allowlist', {
    global: {},
    projects: {},
    never_allowlistable: [],
  })

  const handleChange = async (next: DangerZoneAllowlist) => {
    await settings.set('danger_zone_allowlist', next)
  }

  const neverAllowed = allowlist.never_allowlistable ?? []

  return (
    <div className="space-y-4">
      <SettingSection title="Per-project tool allowlist">
        <p className="text-[11px] text-text-tertiary leading-relaxed pb-2">
          Override the global danger-zone allowlist for this project. <code>Inherit</code> falls back to
          the global default set on the Dex HQ Danger Zone tab. <code>Allow</code> lets the project run
          the tool without an extra confirmation; <code>Block</code> rejects the tool for this project.
        </p>
        <ToolPermissionsSection
          projectId={projectId}
          allowlist={allowlist}
          onChange={handleChange}
          variant="flush"
        />
      </SettingSection>

      {neverAllowed.length > 0 && (
        <div className="rounded-lg border border-accent-red/30 bg-accent-red/5 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldOff className="w-4 h-4 text-accent-red" />
            <p className="text-xs font-semibold text-accent-red">Never allowlistable</p>
          </div>
          <p className="text-[10px] text-text-tertiary leading-relaxed">
            These tools are too destructive to blanket-allow. CEO confirms every invocation individually;
            this pill cannot override that.
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {neverAllowed.map(t => (
              <li key={t} className="text-[10px] font-mono px-2 py-0.5 rounded-md border border-accent-red/30 bg-accent-red/10 text-accent-red">
                {t}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
