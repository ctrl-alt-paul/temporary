/**
 * AuthorityRow — one three-state governance control for a single Dex
 * authority action, scoped to a single project. Shared between the Dex HQ
 * Projects tab (ProjectCard.tsx, until P2d) and the Phase 2
 * ProjectSettingsPanel's General pill.
 *
 * Pure relocation from ProjectCard.tsx:205-270 — same prop shape, same
 * mutations, same optimistic + pending logic. Sharing the component
 * prevents drift between the two surfaces while both exist.
 *
 * Spec: docs/dex/phase-e/01-authority-model.md §2,
 *       docs/dex/phase-2-projects-settings/03-pills.md §1 Authority overrides.
 * @module features/dex/settings/AuthorityRow
 */
import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Lock, ShieldAlert } from 'lucide-react'
import {
  upsertAuthorityRule,
  deleteAuthorityRule,
  type AuthorityRule,
  type AuthorityResolution,
} from '@/services/DexAuthorityService'
import type { Constraint } from '@/features/project/settings/authorityConstraints'
import { resolutionLabel, type AuthorityActionMeta } from './authorityActions'
import { AuthorityPill, type PillState } from './AuthorityPill'

interface Props {
  projectId: string
  meta: AuthorityActionMeta
  projectRule: AuthorityRule | null
  globalRule: AuthorityRule | null
  onChanged: () => void
  /**
   * Optional cross-cutting constraint from `authorityConstraints.ts`. When
   * set: the three-state pill is disabled, an icon renders next to the
   * label, and the constraint reason appears as a tooltip. Backend will
   * short-circuit or override regardless of selection — matches reality.
   */
  constraint?: Constraint | null
}

export function AuthorityRow({ projectId, meta, projectRule, globalRule, onChanged, constraint }: Props) {
  const [pending, setPending] = useState<PillState | null>(null)
  const [optimistic, setOptimistic] = useState<PillState | null>(null)

  const propState: PillState = projectRule
    ? (projectRule.resolution === 'auto' ? 'auto' : 'escalate')
    : 'inherit'
  const current: PillState = optimistic ?? propState

  useEffect(() => {
    if (optimistic && optimistic === propState) setOptimistic(null)
  }, [propState, optimistic])

  const effectiveGlobal: AuthorityResolution = globalRule?.resolution ?? meta.seedDefault
  const inheritHint = `Global default: ${effectiveGlobal} — ${resolutionLabel(effectiveGlobal)}.`

  // Hard-floor contract (Option B, 2026-04-22): when the effective global
  // resolution is `block`, NO project override can bypass it — the backend
  // resolver short-circuits to block regardless of any project rule. Two
  // UI states:
  //
  //  - `globalBlockLockout`  global=block, no project row. Pill disabled,
  //                          red hint with "relax globally first" guidance.
  //  - `projectRowIgnored`   global=block, project row exists (e.g. legacy
  //                          bypass). Pill enabled so CEO can REMOVE the
  //                          dead row; red warning that the row is ignored.
  const globalBlocks = effectiveGlobal === 'block'
  const globalBlockLockout = globalBlocks && !projectRule
  const projectRowIgnored = globalBlocks && !!projectRule

  const upsert = useMutation({
    mutationFn: (resolution: AuthorityResolution) => upsertAuthorityRule({
      scope: 'project', project_id: projectId, role: 'dex', action: meta.action, resolution,
    }),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => { setPending(null); setOptimistic(null) },
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteAuthorityRule(id),
    onSuccess: () => { setPending(null); onChanged() },
    onError: () => { setPending(null); setOptimistic(null) },
  })

  const handleSelect = (next: PillState) => {
    if (next === current) return
    setOptimistic(next)
    setPending(next)
    if (next === 'inherit') {
      if (projectRule) remove.mutate(projectRule.id)
      else { setOptimistic(null); setPending(null) }
    } else {
      upsert.mutate(next as AuthorityResolution)
    }
  }

  const ConstraintIcon = constraint?.tone === 'lock' ? Lock : ShieldAlert

  return (
    <div
      className="rounded-md border border-border/60 bg-bg-primary/30 px-3 py-2.5"
      title={constraint?.reason}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-text-primary inline-flex items-center gap-1.5">
            {meta.label}
            {constraint && (
              <ConstraintIcon
                className={constraint.tone === 'lock' ? 'w-3 h-3 text-accent-amber' : 'w-3 h-3 text-accent-purple'}
                aria-label={constraint.reason}
              />
            )}
          </p>
          <p className="text-[10px] text-text-tertiary mt-0.5 leading-relaxed">{meta.description}</p>
          <p
            className={
              globalBlocks
                ? 'text-[10px] text-accent-red mt-1 font-medium'
                : 'text-[10px] text-text-quaternary mt-1 italic'
            }
          >
            {globalBlockLockout
              ? `${inheritHint} Relax the global rule on the Danger Zone tab before granting per-project autonomy.`
              : projectRowIgnored
              ? `${inheritHint} Your project row (${projectRule?.resolution}) is IGNORED — global block wins. Remove this project override to clean up.`
              : inheritHint}
          </p>
          {constraint && (
            <p className={`text-[10px] mt-1 leading-relaxed ${constraint.tone === 'lock' ? 'text-accent-amber' : 'text-accent-purple'}`}>
              {constraint.reason}
            </p>
          )}
        </div>
        <AuthorityPill
          current={current}
          pending={pending}
          options={['inherit', 'auto', 'escalate']}
          disabled={upsert.isPending || remove.isPending || !!constraint?.disabled || globalBlockLockout}
          onSelect={handleSelect}
        />
      </div>
    </div>
  )
}
