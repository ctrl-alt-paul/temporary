/**
 * Danger Zone settings tab — per-tool autonomous action permissions.
 * Controls what Dex can do without asking. Tools marked never_allowlistable
 * are shown as permanently disabled with an explanation.
 * Spec: docs/dex/05-safety-and-budget.md, docs/dex/10c-settings-page.md
 * @module features/dex/settings/DangerZoneTab
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldAlert, Lock } from 'lucide-react'
import { ToggleSwitch } from '@/components/ui'
import { fetchJson } from '@/services/apiClient'
import { SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

interface DangerZoneAllowlist {
  global: Record<string, boolean>
  projects: Record<string, Record<string, boolean>>
  never_allowlistable: string[]
}

const TOOL_DESCRIPTIONS: Record<string, string> = {
  delete_task: 'Permanently delete a task and its deliverables',
  reset_task: 'Reset a task to pending, discarding progress',
  publish_definition_version: 'Publish a new version of an OS definition (playbook, prompt, validation)',
  revert_definition: 'Revert an OS definition to a previous version',
  approve_proposal: 'Approve a proposal without CEO review',
  create_project_from_brief: 'Create a new project from a briefed idea',
  // Gloworm fix: approve_gate is now allowlistable (previously blocked).
  // force_manual stages still refuse Dex auto-approval even if granted.
  approve_gate: 'Advance a project through a pipeline gate. Force-manual stages always block Dex.',
  approve_deliverable: 'Approve a task deliverable on stages configured `manual`. Force-manual stages always block Dex.',
  send_back_stage: 'Send a project back to a previous stage (always requires CEO)',
}

interface ProjectRow {
  id: string
  name: string
}

export function DangerZoneTab({ settings }: Props) {
  const [selectedProject, setSelectedProject] = useState<string | null>(null)

  const { data: projectsData } = useQuery({
    queryKey: ['dex-projects'],
    queryFn: () => fetchJson<{ projects: ProjectRow[] }>('/dex/read/projects'),
    staleTime: 30_000,
  })
  const projects = projectsData?.projects ?? []

  const { data: toolsData } = useQuery({
    queryKey: ['dex-tools'],
    queryFn: () => fetchJson<{ tools: { name: string; description: string }[] }>('/dex/tools'),
    staleTime: 60_000,
  })

  const allowlist = settings.get<DangerZoneAllowlist>('danger_zone_allowlist', {
    global: {},
    projects: {},
    never_allowlistable: [],
  })

  const neverAllowed = new Set(allowlist.never_allowlistable ?? [])
  const globalFlags = allowlist.global ?? {}

  // Get all tools that have danger-zone relevance
  const dangerTools = Object.keys({ ...globalFlags, ...TOOL_DESCRIPTIONS })
    .filter((v, i, a) => a.indexOf(v) === i) // unique
    .sort()

  const handleToggle = async (toolName: string, enabled: boolean) => {
    const updated: DangerZoneAllowlist = {
      ...allowlist,
      global: { ...globalFlags, [toolName]: enabled },
    }
    try {
      await settings.set('danger_zone_allowlist', updated)
    } catch (err) {
      console.error('[DangerZoneTab] Failed to update allowlist:', err)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 p-3 rounded-lg bg-accent-red/5 border border-accent-red/20">
        <ShieldAlert className="w-4 h-4 text-accent-red shrink-0 mt-0.5" />
        <div>
          <p className="text-xs font-medium text-accent-red">Proceed with caution</p>
          <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">
            Enabling a tool here allows Dex to perform that action autonomously in supervised/autonomous mode
            — without asking you first. All actions are still logged to the ledger and can be reverted.
          </p>
        </div>
      </div>

      <SettingSection title="Global tool permissions">
        <div className="divide-y divide-border/50">
          {dangerTools.map(tool => {
            const isNever = neverAllowed.has(tool)
            const enabled = !isNever && (globalFlags[tool] ?? false)
            const desc = TOOL_DESCRIPTIONS[tool]
              ?? toolsData?.tools?.find(t => t.name === tool)?.description
              ?? 'No description available'

            return (
              <div key={tool} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text-primary font-mono">{tool}</p>
                  <p className="text-[10px] text-text-tertiary mt-0.5">{desc}</p>
                </div>
                {isNever ? (
                  <div className="flex items-center gap-1.5 shrink-0 text-text-tertiary" title="This action always requires CEO approval">
                    <Lock className="w-3 h-3" />
                    <span className="text-[10px]">Locked</span>
                  </div>
                ) : (
                  <ToggleSwitch
                    enabled={enabled}
                    onToggle={() => handleToggle(tool, !enabled)}
                    label={`Allow ${tool} autonomously`}
                  />
                )}
              </div>
            )
          })}
        </div>
      </SettingSection>

      {/* Per-project overrides */}
      <SettingSection title="Per-project overrides">
        <div className="py-3">
          <p className="text-xs text-text-tertiary mb-3">
            Override global permissions for a specific project. A project override takes precedence over the global setting.
          </p>
          <select
            value={selectedProject ?? ''}
            onChange={e => setSelectedProject(e.target.value || null)}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary mb-3"
          >
            <option value="">Select a project...</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>

          {selectedProject && (
            <div className="divide-y divide-border/50">
              {dangerTools.filter(t => !neverAllowed.has(t)).map(tool => {
                const projectFlags = allowlist.projects?.[selectedProject] ?? {}
                const projectEnabled = projectFlags[tool]
                const isOverridden = projectEnabled !== undefined
                const effectiveEnabled = isOverridden ? projectEnabled : (globalFlags[tool] ?? false)
                return (
                  <div key={tool} className="flex items-center justify-between gap-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-text-primary font-mono">{tool}</p>
                      <p className="text-[10px] text-text-tertiary">
                        {isOverridden ? '(project override)' : `(inherits global: ${globalFlags[tool] ? 'allowed' : 'blocked'})`}
                      </p>
                    </div>
                    <ToggleSwitch
                      enabled={effectiveEnabled}
                      onToggle={async () => {
                        const projectOverrides = { ...(allowlist.projects?.[selectedProject] ?? {}), [tool]: !effectiveEnabled }
                        const updated: DangerZoneAllowlist = {
                          ...allowlist,
                          projects: { ...allowlist.projects, [selectedProject]: projectOverrides },
                        }
                        try {
                          await settings.set('danger_zone_allowlist', updated)
                        } catch (err) {
                          console.error('[DangerZoneTab] Failed to update project override:', err)
                        }
                      }}
                      label={`${tool} for project`}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </SettingSection>
    </div>
  )
}
