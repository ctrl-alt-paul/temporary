/**
 * ToolPermissionsSection — per-project overrides for danger_zone tools.
 * Shared between the Dex HQ Projects tab (ProjectCard, until P2d) and the
 * Phase 2 ProjectSettingsPanel Danger zone pill.
 *
 * Pure relocation from ProjectCard.tsx — same prop shape, same JSON schema
 * (`{ global, projects, never_allowlistable }`), same mutation path. The
 * `variant` prop controls whether the shared container chrome renders (the
 * card wraps with a bordered section header; the pill renders it flush).
 *
 * Spec: docs/dex/phase-2-projects-settings/03-pills.md §7 Danger zone.
 * @module features/dex/settings/ToolPermissionsSection
 */
import { useMemo } from 'react'
import { AuthorityPill, type PillState } from './AuthorityPill'

export interface DangerZoneAllowlist {
  global: Record<string, boolean>
  projects: Record<string, Record<string, boolean>>
  never_allowlistable: string[]
}

interface Props {
  projectId: string
  allowlist: DangerZoneAllowlist
  onChange: (next: DangerZoneAllowlist) => Promise<void>
  /** `card` wraps in the old card chrome; `flush` renders naked for pill use. */
  variant?: 'card' | 'flush'
}

export function ToolPermissionsSection({ projectId, allowlist, onChange, variant = 'card' }: Props) {
  const neverAllowed = new Set(allowlist.never_allowlistable ?? [])
  const globalFlags = allowlist.global ?? {}
  const projectFlags = allowlist.projects?.[projectId] ?? {}

  const toolList = useMemo(
    () => Object.keys(globalFlags).filter(t => !neverAllowed.has(t)).sort(),
    [globalFlags, neverAllowed],
  )

  if (toolList.length === 0) return null

  const handleSelect = async (tool: string, state: PillState) => {
    const nextProjectOverrides: Record<string, boolean> = { ...projectFlags }
    if (state === 'inherit') delete nextProjectOverrides[tool]
    else if (state === 'allow') nextProjectOverrides[tool] = true
    else if (state === 'block') nextProjectOverrides[tool] = false
    else return
    const nextProjects = { ...allowlist.projects, [projectId]: nextProjectOverrides }
    if (Object.keys(nextProjectOverrides).length === 0) delete nextProjects[projectId]
    try {
      await onChange({ ...allowlist, projects: nextProjects })
    } catch (err) {
      console.error('[ToolPermissionsSection] change failed:', err)
    }
  }

  const rows = (
    <div className="space-y-1">
      {toolList.map(tool => {
        const projectValue = projectFlags[tool]
        const current: PillState = projectValue === undefined ? 'inherit' : projectValue ? 'allow' : 'block'
        const globalAllowed = !!globalFlags[tool]
        const globalHint = `Global default: ${globalAllowed ? 'Allow' : 'Block'}`
        return (
          <div key={tool} className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-text-primary font-mono">{tool}</p>
              <p className="text-[10px] text-text-quaternary mt-0.5">{globalHint}</p>
            </div>
            <AuthorityPill
              current={current}
              pending={null}
              options={['inherit', 'allow', 'block']}
              onSelect={state => handleSelect(tool, state)}
            />
          </div>
        )
      })}
    </div>
  )

  if (variant === 'flush') return rows

  return (
    <div className="px-4 py-3 border-b border-border/60 space-y-2">
      <div>
        <p className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Tool permissions</p>
        <p className="text-[10px] text-text-quaternary mt-0.5 leading-relaxed">
          Per-project overrides for dangerous tools. Inherit uses the global default set on the Danger Zone tab.
        </p>
      </div>
      {rows}
    </div>
  )
}
