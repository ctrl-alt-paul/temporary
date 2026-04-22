/**
 * Danger Zone tab — global defaults for "what Dex is permitted to do
 * without asking". Two sections:
 *   1. Tool permissions — the coarse danger_zone_allowlist JSON blob
 *      (delete_task, publish_definition_version, approve_proposal, ...).
 *      Tools listed in never_allowlistable are hidden here; they're
 *      governed by authority_rules instead (see the Authority section).
 *   2. Global authority defaults — six Dex actions from authority_rules.
 *      Writes update the global seed rows in-place via
 *      upsertByCompositeKey (scope='global', role='dex').
 *
 * Per-project overrides of BOTH mechanisms live on the Projects tab.
 * Danger Zone = globals only. No mixing.
 *
 * Spec: docs/dex/05-safety-and-budget.md, docs/dex/10c-settings-page.md,
 *       docs/dex/phase-e/01-authority-model.md §2 + §8.
 * @module features/dex/settings/DangerZoneTab
 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldAlert } from 'lucide-react'
import { ToggleSwitch } from '@/components/ui'
import { fetchJson } from '@/services/apiClient'
import {
  listAuthorityRules, upsertAuthorityRule,
  type AuthorityRule, type AuthorityResolution,
} from '@/services/DexAuthorityService'
import { SettingSection } from './SettingRow'
import { AUTHORITY_ACTIONS, AUTHORITY_GROUPS, type AuthorityActionMeta } from './authorityActions'
import { AuthorityPill, type PillState } from './AuthorityPill'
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
}

export function DangerZoneTab({ settings }: Props) {
  const { data: toolsData } = useQuery({
    queryKey: ['dex-tools'],
    queryFn: () => fetchJson<{ tools: { name: string; description: string }[] }>('/dex/tools'),
    staleTime: 60_000,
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

  const neverAllowed = new Set(allowlist.never_allowlistable ?? [])
  const globalFlags = allowlist.global ?? {}

  // Tool-level allowlist: only tools that actually participate in this gate.
  // never_allowlistable tools (approve_gate, send_back_stage) are governed
  // by authority_rules below — not shown here.
  const dangerTools = Object.keys({ ...globalFlags, ...TOOL_DESCRIPTIONS })
    .filter((v, i, a) => a.indexOf(v) === i)
    .filter(t => !neverAllowed.has(t))
    .sort()

  const handleToolToggle = async (toolName: string, enabled: boolean) => {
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

  const rules = rulesQuery.data?.rules ?? []
  const globalDexRules = rules.filter(r => r.scope === 'global' && r.role === 'dex')

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 p-3 rounded-lg bg-accent-red/5 border border-accent-red/20">
        <ShieldAlert className="w-4 h-4 text-accent-red shrink-0 mt-0.5" />
        <div>
          <p className="text-xs font-medium text-accent-red">Global defaults — proceed with caution</p>
          <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">
            These settings apply to every project that hasn't set its own override. Per-project tweaks — including
            overrides for the actions below — live on the <strong className="text-text-secondary">Projects</strong> tab.
            All actions Dex takes are logged to the ledger and can be reverted.
          </p>
        </div>
      </div>

      <SettingSection title="Tool permissions">
        <p className="text-[10px] text-text-tertiary leading-relaxed pb-2">
          Coarse allow/block for dangerous tool calls via <code className="font-mono">/api/dex/invoke</code>. Enable a tool here
          and Dex can invoke it autonomously (in supervised/autonomous/continuous modes). Everything stays ledgered.
        </p>
        <div className="divide-y divide-border/50">
          {dangerTools.map(tool => {
            const enabled = globalFlags[tool] ?? false
            const desc = TOOL_DESCRIPTIONS[tool]
              ?? toolsData?.tools?.find(t => t.name === tool)?.description
              ?? 'No description available'
            return (
              <div key={tool} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text-primary font-mono">{tool}</p>
                  <p className="text-[10px] text-text-tertiary mt-0.5">{desc}</p>
                </div>
                <ToggleSwitch
                  enabled={enabled}
                  onToggle={() => handleToolToggle(tool, !enabled)}
                  label={`Allow ${tool} autonomously`}
                />
              </div>
            )
          })}
        </div>
      </SettingSection>

      <SettingSection title="Authority — global governance">
        <p className="text-[10px] text-text-tertiary leading-relaxed pb-2">
          Per-action governance written to <code className="font-mono">authority_rules</code>. Two contracts:
        </p>
        <ul className="text-[10px] text-text-tertiary leading-relaxed pb-2 pl-4 list-disc space-y-1">
          <li>
            <strong className="text-accent-red">block</strong> is a hard floor — projects CANNOT bypass. Relax the global
            rule here before granting per-project autonomy.
          </li>
          <li>
            <strong className="text-text-secondary">auto</strong> and <strong className="text-text-secondary">escalate</strong> are
            soft defaults — projects may override via the Projects tab or the General pill.
          </li>
        </ul>
        <p className="text-[10px] text-text-tertiary leading-relaxed pb-2">
          Resolution cascade (backend): global <code className="font-mono">block</code> short-circuits; otherwise most-specific
          wins (project + role + action &gt; project + action &gt; role + action &gt; global).
        </p>
        {AUTHORITY_GROUPS.map(group => {
          const actionsInGroup = AUTHORITY_ACTIONS.filter(a => a.group === group.id)
          return (
            <div key={group.id} className="space-y-1.5 pt-2">
              <p className="text-[10px] font-medium text-text-secondary">
                {group.label}
                <span className="text-text-quaternary font-normal"> · {group.description}</span>
              </p>
              {actionsInGroup.map(meta => (
                <GlobalAuthorityRow
                  key={meta.action}
                  meta={meta}
                  rule={globalDexRules.find(r => r.action === meta.action) ?? null}
                  onChanged={() => rulesQuery.refetch()}
                />
              ))}
            </div>
          )
        })}
      </SettingSection>
    </div>
  )
}

function GlobalAuthorityRow({ meta, rule, onChanged }: {
  meta: AuthorityActionMeta
  rule: AuthorityRule | null
  onChanged: () => void
}) {
  const [pending, setPending] = useState<PillState | null>(null)
  const [optimistic, setOptimistic] = useState<PillState | null>(null)

  const propState: PillState = rule
    ? (rule.resolution as PillState)
    : (meta.seedDefault as PillState)
  const current: PillState = optimistic ?? propState

  useEffect(() => {
    if (optimistic && optimistic === propState) setOptimistic(null)
  }, [propState, optimistic])

  const handleSelect = async (next: PillState) => {
    if (next === current) return
    if (next !== 'auto' && next !== 'escalate' && next !== 'block') return
    setOptimistic(next)
    setPending(next)
    try {
      await upsertAuthorityRule({
        scope: 'global',
        project_id: null,
        role: 'dex',
        action: meta.action,
        resolution: next as AuthorityResolution,
      })
      onChanged()
    } catch (err) {
      console.error('[DangerZoneTab] global authority upsert failed:', err)
      setOptimistic(null)
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-text-primary">{meta.label}</p>
        <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{meta.description}</p>
        <p className="text-[10px] text-text-quaternary mt-1 italic">
          Shipped default: {meta.seedDefault}. Set to <code className="font-mono">block</code> for a hard floor; <code className="font-mono">auto</code>/<code className="font-mono">escalate</code> act as soft defaults.
        </p>
      </div>
      <AuthorityPill
        current={current}
        pending={pending}
        options={['auto', 'escalate', 'block']}
        onSelect={handleSelect}
      />
    </div>
  )
}
