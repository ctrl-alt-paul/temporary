/**
 * Org Chart — visual tree: CEO → Dex → Departments
 * Connection lines, centred hierarchy, department detail cards with inline config.
 */
import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Crown, Brain, Package, Palette, Code, TestTube2,
  Server, Megaphone, Save, Loader2, Settings2,
  FolderKanban, AlertCircle, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { listDepartments, getDepartment, updateDepartment } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Department, DepartmentUpdates } from '@/services/DepartmentService'

// ─── Config ─────────────────────────────────────────────────────────────

const DEPT_CONFIG: Record<string, { icon: any; colour: string; bg: string; glow: string }> = {
  product:     { icon: Package,    colour: 'text-accent-purple',  bg: 'bg-accent-purple/15', glow: 'shadow-[0_0_20px_rgba(168,85,247,0.15)]' },
  design:      { icon: Palette,    colour: 'text-accent-magenta', bg: 'bg-accent-magenta/15', glow: 'shadow-[0_0_20px_rgba(236,72,153,0.15)]' },
  engineering: { icon: Code,       colour: 'text-accent-cyan',    bg: 'bg-accent-cyan/15', glow: 'shadow-[0_0_20px_rgba(0,255,255,0.15)]' },
  qa:          { icon: TestTube2,  colour: 'text-accent-green',   bg: 'bg-accent-green/15', glow: 'shadow-[0_0_20px_rgba(74,222,128,0.15)]' },
  ops:         { icon: Server,     colour: 'text-accent-yellow',  bg: 'bg-accent-yellow/15', glow: 'shadow-[0_0_20px_rgba(250,204,21,0.15)]' },
  marketing:   { icon: Megaphone,  colour: 'text-accent-red',     bg: 'bg-accent-red/15', glow: 'shadow-[0_0_20px_rgba(248,113,113,0.15)]' },
}

// ─── Toggle ─────────────────────────────────────────────────────────────

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex items-center gap-2.5 group">
      <div className={cn('relative w-9 h-5 rounded-full transition-colors',
        checked ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border')}>
        <div className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5')} />
      </div>
      <span className="text-xs text-text-secondary group-hover:text-text-primary transition-colors">{label}</span>
    </button>
  )
}

// ─── Model Selector ─────────────────────────────────────────────────────

function ModelSelector({ value, onChange, models, modelsLoading, label, placeholder }: {
  value: string | null; onChange: (v: string | null) => void
  models: { id: string; name?: string }[]; modelsLoading: boolean
  label: string; placeholder: string
}) {
  const [inputValue, setInputValue] = useState(value || '')
  useEffect(() => { setInputValue(value || '') }, [value])

  if (models.length > 0) {
    return (
      <div>
        <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">{label}</label>
        <select value={value ?? ''} onChange={e => onChange(e.target.value || null)}
          className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono focus:outline-none focus:border-accent-cyan/50 transition-colors">
          <option value="">{placeholder}</option>
          {models.map(m => <option key={m.id} value={m.id}>{m.name || m.id}</option>)}
        </select>
      </div>
    )
  }

  return (
    <div>
      <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">{label}</label>
      <input type="text" value={inputValue}
        onChange={e => { setInputValue(e.target.value); onChange(e.target.value || null) }}
        placeholder={modelsLoading ? 'Loading...' : 'e.g. anthropic/claude-sonnet-4-6'}
        className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50 transition-colors" />
    </div>
  )
}

// ─── Connection Lines ────────────────────────────────────────────────────

function VerticalLine({ height = 40 }: { height?: number }) {
  return (
    <div className="flex justify-center" style={{ height }}>
      <div className="w-px h-full border-l-2 border-dashed border-accent-cyan/25" />
    </div>
  )
}

function ConnectionDot() {
  return (
    <div className="flex justify-center">
      <div className="w-2 h-2 rounded-full bg-accent-cyan/30 border border-accent-cyan/50" />
    </div>
  )
}

function SectionLabel({ text }: { text: string }) {
  return (
    <div className="flex justify-center">
      <span className="px-3 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-widest bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/20">
        {text}
      </span>
    </div>
  )
}

// ─── Leadership Card ─────────────────────────────────────────────────────

function LeaderCard({ name, role, subtitle, icon: Icon, accentColour, badgeBg, model }: {
  name: string; role: string; subtitle: string; icon: any
  accentColour: string; badgeBg: string; model?: string
}) {
  return (
    <div className="flex justify-center">
      <div className={cn(
        'relative w-full max-w-md rounded-xl border border-border bg-bg-secondary p-5',
        'shadow-[0_0_30px_rgba(0,0,0,0.3)]',
      )}>
        {/* Role badge above card */}
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <span className={cn('px-3 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-widest border', badgeBg)}>
            {role}
          </span>
        </div>

        <div className="flex items-center gap-4 mt-1">
          <div className={cn('p-3 rounded-xl', accentColour.replace('text-', 'bg-').replace(/\/\d+$/, '/20'))}>
            <Icon className={cn('w-7 h-7', accentColour)} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-lg font-bold text-text-primary">{name}</p>
              <Badge variant="green" dot className="text-[10px]">Active</Badge>
            </div>
            <p className="text-xs text-text-tertiary">{subtitle}</p>
            {model && <p className="text-[10px] font-mono text-accent-cyan mt-1">{model}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Department Card ─────────────────────────────────────────────────────

function DepartmentCard({ dept, models, modelsLoading, onConfigOpen }: {
  dept: Department
  models: { id: string; name?: string }[]
  modelsLoading: boolean
  onConfigOpen: () => void
}) {
  const config = DEPT_CONFIG[dept.id] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary', glow: '' }
  const Icon = config.icon

  const detailQuery = useQuery({
    queryKey: ['department', dept.id],
    queryFn: () => getDepartment(dept.id),
    staleTime: 30000,
  })
  const stats = detailQuery.data?.stats

  const taskCount = stats?.tasks.total ?? 0
  const activeCount = (stats?.tasks.in_progress ?? 0) + (stats?.tasks.queued ?? 0)

  return (
    <div className="flex flex-col items-center">
      {/* Drop line from horizontal bar */}
      <div className="w-px h-6 border-l-2 border-dashed border-accent-cyan/25" />
      <div className="w-2 h-2 rounded-full bg-accent-cyan/30 border border-accent-cyan/50 -mt-px" />

      {/* Card */}
      <div className={cn(
        'w-full rounded-xl border border-border bg-bg-secondary overflow-hidden mt-1',
        dept.is_active && config.glow,
        !dept.is_active && 'opacity-40',
      )}>
        {/* Header */}
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className={cn('p-1.5 rounded-lg', config.bg)}>
                <Icon className={cn('w-4 h-4', config.colour)} />
              </div>
              <div>
                <h3 className={cn('text-sm font-bold', config.colour)}>{dept.name}</h3>
                <p className="text-[9px] text-text-tertiary uppercase tracking-wider">Department</p>
              </div>
            </div>
            {taskCount > 0 && (
              <Badge variant="cyan" className="text-[9px]">{activeCount} active</Badge>
            )}
          </div>

          {/* Model info */}
          <div className="rounded-lg bg-bg-tertiary/60 border border-border/50 p-2.5 mt-2">
            <p className="text-[10px] text-text-tertiary mb-0.5">Model</p>
            <p className="text-xs font-mono text-text-primary truncate">
              {dept.model_primary ? dept.model_primary.split('/').pop() : 'Default'}
            </p>
            {dept.model_primary && (
              <p className="text-[9px] text-text-tertiary font-mono truncate mt-0.5">
                {dept.model_primary.split('/')[0]}
              </p>
            )}
          </div>

          {/* Stats row */}
          {stats && taskCount > 0 && (
            <div className="flex items-center gap-3 mt-2 text-[10px] text-text-tertiary">
              {stats.tasks.completed > 0 && (
                <span className="text-accent-green">✓ {stats.tasks.completed} done</span>
              )}
              {stats.tasks.in_progress > 0 && (
                <span className="text-accent-cyan">● {stats.tasks.in_progress} active</span>
              )}
              {stats.tasks.queued > 0 && (
                <span>○ {stats.tasks.queued} queued</span>
              )}
            </div>
          )}
        </div>

        {/* Active projects */}
        {stats && stats.activeProjects.length > 0 && (
          <div className="px-4 pb-3 border-t border-border/30 pt-2">
            <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-1.5">Projects</p>
            {stats.activeProjects.map(p => (
              <div key={p.id} className="flex items-center gap-1.5 mb-0.5">
                <FolderKanban className="w-2.5 h-2.5 text-text-tertiary" />
                <span className="text-[10px] text-text-secondary truncate">{p.name}</span>
              </div>
            ))}
          </div>
        )}

        {/* Configure button */}
        <div className="px-4 pb-3">
          <button onClick={onConfigOpen}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-medium text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors w-full justify-center border border-border/50">
            <Settings2 className="w-3 h-3" /> Configure
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Config Modal ────────────────────────────────────────────────────────

function ConfigModal({ dept, models, modelsLoading, onClose }: {
  dept: Department; models: { id: string; name?: string }[]
  modelsLoading: boolean; onClose: () => void
}) {
  const queryClient = useQueryClient()
  const config = DEPT_CONFIG[dept.id] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary', glow: '' }
  const Icon = config.icon

  const [form, setForm] = useState<DepartmentUpdates>({
    model_primary: dept.model_primary ?? '',
    model_secondary: dept.model_secondary ?? '',
    token_budget: dept.token_budget,
    is_active: dept.is_active,
  })
  const [saveError, setSaveError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (updates: DepartmentUpdates) => updateDepartment(dept.id, updates),
    onSuccess: () => {
      setSaveError(null)
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      queryClient.invalidateQueries({ queryKey: ['department', dept.id] })
      onClose()
    },
    onError: (err: Error) => setSaveError(err.message),
  })

  return (
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={onClose} />
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
        <div className="w-full max-w-md bg-bg-secondary border border-border rounded-xl shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className={cn('p-2 rounded-lg', config.bg)}>
                <Icon className={cn('w-4 h-4', config.colour)} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-text-primary">{dept.name} Configuration</h3>
                <p className="text-[10px] text-text-tertiary">{dept.role}</p>
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Form */}
          <div className="px-5 py-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ModelSelector value={form.model_primary as string | null} onChange={v => setForm({ ...form, model_primary: v })}
                models={models} modelsLoading={modelsLoading} label="Primary Model" placeholder="Inherit default" />
              <ModelSelector value={form.model_secondary as string | null} onChange={v => setForm({ ...form, model_secondary: v })}
                models={models} modelsLoading={modelsLoading} label="Secondary Model" placeholder="None" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">Token Budget</label>
                <input type="number" value={form.token_budget ?? ''}
                  onChange={e => setForm({ ...form, token_budget: e.target.value ? parseInt(e.target.value) : null })}
                  placeholder="No limit"
                  className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50 transition-colors" />
              </div>
              <div className="pb-0.5">
                <Toggle checked={form.is_active ?? dept.is_active} onChange={v => setForm({ ...form, is_active: v })} label="Active" />
              </div>
            </div>
            {saveError && (
              <div className="flex items-center gap-1.5 text-xs text-accent-red">
                <AlertCircle className="w-3 h-3" /> {saveError}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex gap-2 px-5 pb-4">
            <Button variant="primary" size="sm" onClick={() => mutation.mutate(form)} disabled={mutation.isPending} className="flex-1">
              {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
              Save Changes
            </Button>
            <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">Cancel</Button>
          </div>
        </div>
      </div>
    </>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────

export default function OrgChart() {
  const { isConnected } = useGatewayStatus()
  const [configDept, setConfigDept] = useState<Department | null>(null)

  const { data: depts, isLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: listDepartments,
    refetchInterval: 60000,
  })

  const modelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: isConnected,
    staleTime: 60000,
  })
  const models = modelsQuery.data?.models ?? []

  const departmentsList = depts ?? []
  const activeCount = departmentsList.filter(d => d.is_active).length

  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description={`${activeCount} of ${departmentsList.length} departments active`}
      />

      <div className="space-y-0">
        {/* ── CEO ── */}
        <LeaderCard
          name="Paul" role="Founder & CEO"
          subtitle="Vision, priorities, product direction, approvals"
          icon={Crown} accentColour="text-accent-amber"
          badgeBg="bg-accent-amber/15 text-accent-amber border-accent-amber/30"
        />
        <VerticalLine />
        <ConnectionDot />
        <VerticalLine height={20} />

        {/* ── Dex ── */}
        <LeaderCard
          name="Dex" role="Chief of Staff"
          subtitle="Orchestration, routing, quality control, memory"
          icon={Brain} accentColour="text-accent-cyan"
          badgeBg="bg-accent-cyan/15 text-accent-cyan border-accent-cyan/30"
          model="anthropic/claude-sonnet-4-6"
        />
        <VerticalLine />
        <ConnectionDot />
        <VerticalLine height={10} />

        {/* ── Fan-out label ── */}
        <SectionLabel text="Departments" />

        {/* ── Horizontal connection bar ── */}
        <div className="flex justify-center mt-2">
          <div className="w-[85%] max-w-4xl h-px border-t-2 border-dashed border-accent-cyan/25 relative">
            {/* Dots at endpoints */}
            <div className="absolute -left-1 -top-[5px] w-2.5 h-2.5 rounded-full bg-accent-cyan/30 border border-accent-cyan/50" />
            <div className="absolute -right-1 -top-[5px] w-2.5 h-2.5 rounded-full bg-accent-cyan/30 border border-accent-cyan/50" />
          </div>
        </div>

        {/* ── Department Cards Grid ── */}
        {isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-4 mt-0 px-4">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-48" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-x-4 gap-y-0 mt-0">
            {departmentsList.map(dept => (
              <DepartmentCard
                key={dept.id}
                dept={dept}
                models={models}
                modelsLoading={modelsQuery.isLoading}
                onConfigOpen={() => setConfigDept(dept)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Config modal */}
      {configDept && (
        <ConfigModal
          dept={configDept}
          models={models}
          modelsLoading={modelsQuery.isLoading}
          onClose={() => setConfigDept(null)}
        />
      )}
    </PageContainer>
  )
}
