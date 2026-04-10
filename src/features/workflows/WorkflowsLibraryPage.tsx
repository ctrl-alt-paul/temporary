/**
 * Workflows library — primary OS surface. Originally Phase 4 hardening
 * Piece B3, polished in Pass 1.3 of the visual sweep.
 *
 * The page replaces the flat 58-card playbooks library with workflow
 * clusters grouped by category (task / operational / meta). Filters
 * persist in the URL via useSearchParams so back-navigation from a
 * workflow detail page restores the user's view exactly.
 *
 * Visual standard: matches ProjectsPage / ProposalsPage — hero header
 * with summary stat strip, prominent category section headers, polished
 * WorkflowCard with type composition chips, mobile responsive grid.
 */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Workflow as WorkflowIcon, Layers, Cpu, Sparkles, RefreshCw } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import { ErrorCard, EmptyState } from '@/components/ui'
import { Modal } from '@/components/ui/Modal'
import { listWorkflows, updateRegistry } from '@/services/OsWorkflowService'
import { getEngineModels } from '@/services/ProjectService'
import type { EngineModelsMap, EngineModel } from '@/types/project'
import { Button } from '@/components/ui'
import type { OsWorkflowSummary, OsWorkflowCategory } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'
import { WorkflowCard } from './components/WorkflowCard'

const CATEGORY_META: Record<OsWorkflowCategory, { label: string; short: string; icon: typeof Layers; description: string; accent: string }> = {
  task: {
    label: 'Task workflows',
    short: 'Task',
    icon: Layers,
    accent: 'text-accent-cyan',
    description: 'Run when a task of a given department + type executes. Each clusters the primary playbook, shared common modules, prompts, runtime modules, cross-cutting validations, and parser contracts that apply.',
  },
  operational: {
    label: 'Operational workflows',
    short: 'Operational',
    icon: Cpu,
    accent: 'text-accent-purple',
    description: 'Background processes — scheduler, work queue, AI review, project chat, validation runner, evidence importers, and similar surfaces.',
  },
  meta: {
    label: 'Meta workflows',
    short: 'Meta',
    icon: Sparkles,
    accent: 'text-accent-magenta',
    description: 'Self-referential workflows — for example, the AI review system itself.',
  },
}

const CATEGORY_ORDER: OsWorkflowCategory[] = ['task', 'operational', 'meta']

// ─── Filter pill ─────────────────────────────────────────────────────────

function FilterPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'px-3 py-1.5 rounded-full text-xs font-medium transition-all whitespace-nowrap min-h-[32px]',
        active
          ? 'bg-accent-cyan/15 text-accent-cyan ring-1 ring-accent-cyan/30 shadow-sm shadow-accent-cyan/10'
          : 'bg-bg-tertiary text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary/80 ring-1 ring-transparent',
      )}
    >
      {label}
    </button>
  )
}

// ─── Hero summary stat ──────────────────────────────────────────────────

function CategoryStat({
  category, count, active, onClick,
}: { category: OsWorkflowCategory; count: number; active: boolean; onClick: () => void }) {
  const meta = CATEGORY_META[category]
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`workflow-stat-${category}`}
      className={cn(
        'group relative flex items-center gap-3 rounded-xl border bg-bg-secondary px-3 py-2.5 sm:px-4 sm:py-3',
        'transition-all text-left',
        active
          ? 'border-accent-cyan/50 shadow-md shadow-accent-cyan/10'
          : 'border-border hover:border-accent-cyan/30 hover:-translate-y-0.5',
      )}
    >
      <div className={cn('w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-bg-tertiary flex items-center justify-center', meta.accent)}>
        <Icon size={16} />
      </div>
      <div className="min-w-0">
        <div className="text-lg sm:text-xl font-semibold text-text-primary tabular-nums leading-none">{count}</div>
        <div className="text-[10px] uppercase tracking-wide text-text-tertiary mt-1">{meta.short}</div>
      </div>
    </button>
  )
}

// ─── Update Registry Dialog ─────────────────────────────────────────────

const REGISTRY_ENGINE_OPTIONS = [
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'codex', label: 'Codex CLI' },
  { value: 'cursor', label: 'Cursor' },
]

function UpdateRegistryDialog({ onClose }: { onClose: () => void }) {
  const [engine, setEngine] = useState('claude-code')
  const [model, setModel] = useState<string | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 60_000,
  })
  const engineModels: EngineModel[] = (engineModelsQuery.data as EngineModelsMap)?.[engine] ?? []

  const handleStart = async () => {
    setIsRunning(true)
    setResult(null)
    try {
      await updateRegistry({ engine, model })
      // Job dispatched — keep showing running state
      setResult({
        ok: true,
        message: 'Registry update is running in the background. The CLI agent is reading the codebase and updating the registry. This may take 10-15 minutes. Check git status or server logs for progress.',
      })
      // Don't set isRunning to false — the job is still running on the server
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message ?? 'Registry update failed to start' })
      setIsRunning(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Update Workflow Registry" size="sm">
      <div className="space-y-4">
        <p className="text-xs text-text-secondary">
          A CLI agent reads the codebase and updates <code className="text-[11px] px-1 py-0.5 bg-bg-tertiary rounded border border-border">osWorkflowRegistry.js</code> plus importer files.
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] text-text-tertiary mb-1">Engine</label>
            <select
              value={engine}
              onChange={(e) => { setEngine(e.target.value); setModel(null) }}
              className="w-full text-xs bg-bg-tertiary text-text-primary border border-border rounded-md px-3 py-2"
            >
              {REGISTRY_ENGINE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-text-tertiary mb-1">Model</label>
            <select
              value={model ?? ''}
              onChange={(e) => setModel(e.target.value || null)}
              className="w-full text-xs bg-bg-tertiary text-text-primary border border-border rounded-md px-3 py-2"
            >
              <option value="">Default model</option>
              {engineModels.map((m: EngineModel) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>
        </div>

        {result && (
          <div className={cn(
            'rounded-lg border p-3 text-xs',
            result.ok ? 'border-accent-green/30 bg-accent-green/5 text-text-primary' : 'border-accent-red/30 bg-accent-red/5 text-accent-red',
          )}>
            {result.message}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleStart} disabled={isRunning}>
            <RefreshCw size={14} className={cn('mr-1.5', isRunning && 'animate-spin')} />
            {isRunning ? 'Updating…' : 'Start'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────

export default function WorkflowsLibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const category = (searchParams.get('category') ?? 'all') as OsWorkflowCategory | 'all'
  const department = searchParams.get('department') ?? 'all'

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value === 'all') next.delete(key)
    else next.set(key, value)
    setSearchParams(next, { replace: true })
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['os-workflows'],
    queryFn: listWorkflows,
  })

  const workflows = data?.workflows ?? []

  const usedDepartments = useMemo(() => {
    const set = new Set<string>()
    for (const w of workflows) if (w.department) set.add(w.department)
    return [...set].sort()
  }, [workflows])

  const counts = useMemo(() => {
    const out: Record<OsWorkflowCategory, number> = { task: 0, operational: 0, meta: 0 }
    for (const w of workflows) out[w.category]++
    return out
  }, [workflows])

  const filtered = useMemo(() => workflows.filter((w) => {
    if (category !== 'all' && w.category !== category) return false
    if (department !== 'all' && w.department !== department) return false
    return true
  }), [workflows, category, department])

  const grouped = useMemo(() => {
    const out: Record<OsWorkflowCategory, OsWorkflowSummary[]> = { task: [], operational: [], meta: [] }
    for (const w of filtered) out[w.category].push(w)
    return out
  }, [filtered])

  const totalMembers = useMemo(() => workflows.reduce((acc, w) => acc + w.member_count, 0), [workflows])
  const [showRegistryDialog, setShowRegistryDialog] = useState(false)

  return (
    <PageContainer>
      {/* ─── Hero header ──────────────────────────────────────────────── */}
      <header className="mb-5 sm:mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-accent-cyan/20 to-accent-magenta/15 ring-1 ring-accent-cyan/30 flex items-center justify-center text-accent-cyan">
            <WorkflowIcon size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold text-text-primary leading-tight">Workflows</h1>
            <p className="text-xs sm:text-sm text-text-tertiary mt-0.5">
              {isLoading
                ? 'Loading…'
                : `${workflows.length} workflows · ${totalMembers} managed definitions across the OS`}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setShowRegistryDialog(true)}>
            <RefreshCw size={14} className="mr-1.5" />
            Update Registry
          </Button>
        </div>

        {/* Stat strip — also doubles as a category quick-filter */}
        {workflows.length > 0 && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-4" data-testid="workflow-stat-strip">
            {CATEGORY_ORDER.map((c) => (
              <CategoryStat
                key={c}
                category={c}
                count={counts[c]}
                active={category === c}
                onClick={() => setParam('category', category === c ? 'all' : c)}
              />
            ))}
          </div>
        )}
      </header>

      {/* ─── Filter bar (department + reset) ─────────────────────────── */}
      {workflows.length > 0 && (usedDepartments.length > 0 || category !== 'all' || department !== 'all') && (
        <div className="flex flex-wrap items-center gap-1.5 mb-5" data-testid="workflow-department-filters">
          <span className="text-[11px] uppercase tracking-wide text-text-tertiary mr-1">Department</span>
          <FilterPill label="All" active={department === 'all'} onClick={() => setParam('department', 'all')} />
          {usedDepartments.map((d) => (
            <FilterPill
              key={d}
              label={d}
              active={department === d}
              onClick={() => setParam('department', department === d ? 'all' : d)}
            />
          ))}
          {(category !== 'all' || department !== 'all') && (
            <button
              type="button"
              onClick={() => { setParam('category', 'all'); setParam('department', 'all') }}
              className="ml-auto text-[11px] text-text-tertiary hover:text-accent-cyan transition-colors"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* ─── Content ─────────────────────────────────────────────────── */}
      {error ? (
        <ErrorCard error={error as Error} />
      ) : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl bg-bg-secondary border border-border h-44" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={WorkflowIcon}
          message="No workflows match your filters"
          description="Try clearing the category or department filters."
        />
      ) : (
        <div className="space-y-7 sm:space-y-8">
          {CATEGORY_ORDER.map((c) => {
            const items = grouped[c]
            if (items.length === 0) return null
            const meta = CATEGORY_META[c]
            const Icon = meta.icon
            return (
              <section key={c} data-testid={`workflow-section-${c}`}>
                <div className="flex items-start gap-2.5 mb-3">
                  <div className={cn('w-7 h-7 rounded-md bg-bg-tertiary flex items-center justify-center shrink-0 mt-0.5', meta.accent)}>
                    <Icon size={14} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-text-primary">
                      {meta.label} <span className="text-text-tertiary tabular-nums">· {items.length}</span>
                    </h2>
                    <p className="text-[11px] text-text-tertiary mt-0.5 leading-relaxed max-w-3xl">{meta.description}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
                  {items.map((w) => (
                    <WorkflowCard key={w.id} workflow={w} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
      {showRegistryDialog && <UpdateRegistryDialog onClose={() => setShowRegistryDialog(false)} />}
    </PageContainer>
  )
}
