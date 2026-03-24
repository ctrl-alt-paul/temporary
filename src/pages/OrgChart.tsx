/**
 * Org Chart — company structure with inline department configuration.
 * CEO → Dex → 6 Departments (all visible, config inline)
 */
import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Crown, Brain, Package, Palette, Code, TestTube2,
  Server, Megaphone, Save, Loader2, Settings2, ListTodo,
  FolderKanban, Zap, ChevronDown, ChevronRight, AlertCircle,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { listDepartments, getDepartment, updateDepartment } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Department, DepartmentUpdates } from '@/services/DepartmentService'

// ─── Config ─────────────────────────────────────────────────────────────

const DEPT_CONFIG: Record<string, { icon: any; colour: string; bg: string; accent: string; border: string }> = {
  product:     { icon: Package,    colour: 'text-accent-purple',  bg: 'bg-accent-purple/10', accent: 'border-accent-purple/40', border: 'border-l-accent-purple' },
  design:      { icon: Palette,    colour: 'text-accent-magenta', bg: 'bg-accent-magenta/10', accent: 'border-accent-magenta/40', border: 'border-l-accent-magenta' },
  engineering: { icon: Code,       colour: 'text-accent-cyan',    bg: 'bg-accent-cyan/10', accent: 'border-accent-cyan/40', border: 'border-l-accent-cyan' },
  qa:          { icon: TestTube2,  colour: 'text-accent-green',   bg: 'bg-accent-green/10', accent: 'border-accent-green/40', border: 'border-l-accent-green' },
  ops:         { icon: Server,     colour: 'text-accent-yellow',  bg: 'bg-accent-yellow/10', accent: 'border-accent-yellow/40', border: 'border-l-accent-yellow' },
  marketing:   { icon: Megaphone,  colour: 'text-accent-red',     bg: 'bg-accent-red/10', accent: 'border-accent-red/40', border: 'border-l-accent-red' },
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
  value: string | null
  onChange: (v: string | null) => void
  models: { id: string; name?: string }[]
  modelsLoading: boolean
  label: string
  placeholder: string
}) {
  const [inputValue, setInputValue] = useState(value || '')

  useEffect(() => {
    setInputValue(value || '')
  }, [value])

  // If models are available, show a select. Otherwise, show an editable text input.
  if (models.length > 0) {
    return (
      <div>
        <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">{label}</label>
        <select value={value ?? ''} onChange={e => onChange(e.target.value || null)}
          className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono focus:outline-none focus:border-accent-cyan/50 transition-colors">
          <option value="">{placeholder}</option>
          {models.map(m => (
            <option key={m.id} value={m.id}>{m.name || m.id}</option>
          ))}
        </select>
      </div>
    )
  }

  // No models list — show text input with current value
  return (
    <div>
      <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">{label}</label>
      <input
        type="text" value={inputValue}
        onChange={e => { setInputValue(e.target.value); onChange(e.target.value || null) }}
        placeholder={modelsLoading ? 'Loading models...' : 'e.g. anthropic/claude-sonnet-4-6'}
        className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50 transition-colors"
      />
      {!modelsLoading && (
        <p className="text-[9px] text-text-tertiary/60 mt-0.5">Type model ID (format: provider/model-name)</p>
      )}
    </div>
  )
}

// ─── Department Row ─────────────────────────────────────────────────────

function DepartmentRow({ dept, models, modelsLoading }: {
  dept: Department; models: { id: string; name?: string }[]; modelsLoading: boolean
}) {
  const queryClient = useQueryClient()
  const config = DEPT_CONFIG[dept.id] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary', accent: 'border-border', border: 'border-l-border' }
  const Icon = config.icon

  const [expanded, setExpanded] = useState(false)
  const [form, setForm] = useState<DepartmentUpdates | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Fetch stats when expanded
  const detailQuery = useQuery({
    queryKey: ['department', dept.id],
    queryFn: () => getDepartment(dept.id),
    enabled: expanded,
  })
  const stats = detailQuery.data?.stats

  const mutation = useMutation({
    mutationFn: (updates: DepartmentUpdates) => updateDepartment(dept.id, updates),
    onSuccess: () => {
      setSaveError(null)
      setForm(null)
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      queryClient.invalidateQueries({ queryKey: ['department', dept.id] })
    },
    onError: (err: Error) => setSaveError(err.message),
  })

  const startEdit = () => {
    setForm({
      model_primary: dept.model_primary ?? '',
      model_secondary: dept.model_secondary ?? '',
      token_budget: dept.token_budget,
      is_active: dept.is_active,
    })
  }

  const isEditing = form !== null

  return (
    <div className={cn('rounded-xl border bg-bg-secondary overflow-hidden border-l-[3px]', config.border,
      !dept.is_active && 'opacity-50')}>
      {/* Header row — always visible */}
      <div className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-bg-tertiary/30 transition-colors"
        onClick={() => { setExpanded(!expanded); if (!expanded) setSaveError(null) }}>
        <div className={cn('p-2 rounded-lg shrink-0', config.bg)}>
          <Icon className={cn('w-4 h-4', config.colour)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-text-primary">{dept.name}</h3>
            <Badge variant={dept.is_active ? 'green' : 'default'} dot className="text-[9px]">
              {dept.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="text-[11px] text-text-tertiary truncate">{dept.role}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[10px] font-mono text-text-tertiary hidden sm:block">
            {dept.model_primary || 'default'}
          </span>
          {expanded ? <ChevronDown className="w-4 h-4 text-text-tertiary" /> : <ChevronRight className="w-4 h-4 text-text-tertiary" />}
        </div>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div className="border-t border-border">
          {/* Stats bar */}
          <div className="grid grid-cols-4 gap-px bg-border/50">
            <div className="bg-bg-secondary px-3 py-2">
              <p className="text-[9px] text-text-tertiary uppercase tracking-wider">Model</p>
              <p className="text-xs font-mono text-text-primary truncate mt-0.5">{dept.model_primary || 'default'}</p>
            </div>
            <div className="bg-bg-secondary px-3 py-2">
              <p className="text-[9px] text-text-tertiary uppercase tracking-wider">Tasks</p>
              <p className="text-xs text-text-primary mt-0.5">
                {stats ? `${stats.tasks.completed}/${stats.tasks.total} done` : '—'}
              </p>
            </div>
            <div className="bg-bg-secondary px-3 py-2">
              <p className="text-[9px] text-text-tertiary uppercase tracking-wider">Tokens</p>
              <p className="text-xs text-text-primary mt-0.5">
                {stats ? (stats.tasks.tokens_used || 0).toLocaleString() : '—'}
              </p>
            </div>
            <div className="bg-bg-secondary px-3 py-2">
              <p className="text-[9px] text-text-tertiary uppercase tracking-wider">Budget</p>
              <p className="text-xs text-text-primary mt-0.5">
                {dept.token_budget ? dept.token_budget.toLocaleString() : 'None'}
              </p>
            </div>
          </div>

          {/* Config section */}
          <div className="px-4 py-3">
            {!isEditing ? (
              <Button variant="secondary" size="sm" onClick={(e) => { e.stopPropagation(); startEdit() }}>
                <Settings2 className="w-3.5 h-3.5 mr-1.5" /> Configure
              </Button>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <ModelSelector
                    value={form.model_primary as string | null}
                    onChange={v => setForm({ ...form!, model_primary: v })}
                    models={models}
                    modelsLoading={modelsLoading}
                    label="Primary Model"
                    placeholder="Inherit default"
                  />
                  <ModelSelector
                    value={form.model_secondary as string | null}
                    onChange={v => setForm({ ...form!, model_secondary: v })}
                    models={models}
                    modelsLoading={modelsLoading}
                    label="Secondary Model"
                    placeholder="None"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">Token Budget</label>
                    <input type="number" value={form.token_budget ?? ''}
                      onChange={e => setForm({ ...form!, token_budget: e.target.value ? parseInt(e.target.value) : null })}
                      placeholder="No limit"
                      className="w-full bg-bg-primary border border-border rounded-lg px-3 py-1.5 text-xs text-text-primary font-mono placeholder:text-text-tertiary/40 focus:outline-none focus:border-accent-cyan/50 transition-colors" />
                  </div>
                  <div className="pb-0.5">
                    <Toggle
                      checked={form.is_active ?? dept.is_active}
                      onChange={v => setForm({ ...form!, is_active: v })}
                      label="Department active"
                    />
                  </div>
                </div>
                {saveError && (
                  <div className="flex items-center gap-1.5 text-xs text-accent-red">
                    <AlertCircle className="w-3 h-3" /> {saveError}
                  </div>
                )}
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => mutation.mutate(form!)} disabled={mutation.isPending}>
                    {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                    Save
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => { setForm(null); setSaveError(null) }}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Active projects */}
          {stats && stats.activeProjects.length > 0 && (
            <div className="px-4 pb-3">
              <p className="text-[9px] text-text-tertiary uppercase tracking-wider mb-1.5">Active Projects</p>
              <div className="flex flex-wrap gap-1.5">
                {stats.activeProjects.map(p => (
                  <span key={p.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-bg-tertiary text-text-secondary border border-border">
                    <FolderKanban className="w-2.5 h-2.5" /> {p.name}
                    <Badge variant="cyan" className="text-[8px] ml-0.5">{p.stage}</Badge>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────

export default function OrgChart() {
  const { isConnected } = useGatewayStatus()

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

      {/* Leadership */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <Card accent="amber" glow>
          <CardContent className="py-3 px-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-accent-amber/20 rounded-lg shrink-0">
                <Crown className="w-5 h-5 text-accent-amber" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-text-primary">Paul</p>
                  <Badge variant="amber" className="text-[9px]">CEO</Badge>
                </div>
                <p className="text-[11px] text-text-tertiary">Vision, priorities, approvals</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card accent="cyan" glow>
          <CardContent className="py-3 px-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-accent-cyan/20 rounded-lg shrink-0">
                <Brain className="w-5 h-5 text-accent-cyan" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-text-primary">Dex</p>
                  <Badge variant="cyan" className="text-[9px]">Chief of Staff</Badge>
                </div>
                <p className="text-[11px] text-text-tertiary">Orchestration, routing, quality</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Departments */}
      <div className="space-y-2">
        {isLoading ? (
          [0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-16" />
          ))
        ) : (
          departmentsList.map(dept => (
            <DepartmentRow key={dept.id} dept={dept} models={models} modelsLoading={modelsQuery.isLoading} />
          ))
        )}
      </div>
    </PageContainer>
  )
}
