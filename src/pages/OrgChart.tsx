/**
 * Org Chart — visual company structure with department detail + config.
 * CEO → Dex (Chief of Staff) → 6 Departments
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Crown, Brain, Package, Palette, Code, TestTube2,
  Server, Megaphone, ArrowLeft, Save, Loader2,
  Settings2, ListTodo, FolderKanban, Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { listDepartments, getDepartment, updateDepartment } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Department, DepartmentUpdates } from '@/services/DepartmentService'

// ─── Department icon + colour mapping ────────────────────────────────────

const DEPT_CONFIG: Record<string, { icon: any; colour: string; bg: string; accent: string }> = {
  product:     { icon: Package,    colour: 'text-accent-purple',  bg: 'bg-accent-purple/15', accent: 'border-accent-purple/40' },
  design:      { icon: Palette,    colour: 'text-accent-magenta', bg: 'bg-accent-magenta/15', accent: 'border-accent-magenta/40' },
  engineering: { icon: Code,       colour: 'text-accent-cyan',    bg: 'bg-accent-cyan/15', accent: 'border-accent-cyan/40' },
  qa:          { icon: TestTube2,  colour: 'text-accent-green',   bg: 'bg-accent-green/15', accent: 'border-accent-green/40' },
  ops:         { icon: Server,     colour: 'text-accent-yellow',  bg: 'bg-accent-yellow/15', accent: 'border-accent-yellow/40' },
  marketing:   { icon: Megaphone,  colour: 'text-accent-red',     bg: 'bg-accent-red/15', accent: 'border-accent-red/40' },
}

// ─── Toggle Switch ───────────────────────────────────────────────────────

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2.5 group"
    >
      <div className={cn(
        'relative w-9 h-5 rounded-full transition-colors',
        checked ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border',
      )}>
        <div className={cn(
          'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5',
        )} />
      </div>
      <span className="text-xs text-text-secondary group-hover:text-text-primary transition-colors">{label}</span>
    </button>
  )
}

// ─── Connection Lines ────────────────────────────────────────────────────

function VerticalDash({ height = 'h-8' }: { height?: string }) {
  return (
    <div className="flex justify-center">
      <div className={cn('w-px border-l border-dashed border-accent-cyan/30', height)} />
    </div>
  )
}

// ─── Leadership Cards ────────────────────────────────────────────────────

function LeadershipCard({ name, role, subtitle, icon: Icon }: {
  name: string; role: string; subtitle: string; icon: any
}) {
  return (
    <Card accent="amber" glow className="w-full max-w-md mx-auto">
      <CardContent className="py-4 px-5">
        <div className="flex items-center gap-4">
          <div className="p-2.5 bg-accent-amber/20 rounded-xl shrink-0">
            <Icon className="w-6 h-6 text-accent-amber" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-base font-semibold text-text-primary">{name}</p>
              <Badge variant="purple" className="text-[10px]">{role}</Badge>
            </div>
            <p className="text-xs text-text-tertiary mt-0.5">{subtitle}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── Department Card (grid view) ─────────────────────────────────────────

function DepartmentCard({ dept, onClick }: { dept: Department; onClick: () => void }) {
  const config = DEPT_CONFIG[dept.id] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary', accent: 'border-border' }
  const Icon = config.icon

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full text-left rounded-xl border bg-bg-secondary p-4 transition-all',
        'hover:shadow-lg hover:scale-[1.02] active:scale-[0.98]',
        dept.is_active ? cn('border-border hover:' + config.accent) : 'border-border/50 opacity-40 hover:opacity-60',
      )}
    >
      {/* Icon + status row */}
      <div className="flex items-center justify-between mb-3">
        <div className={cn('p-2 rounded-lg', config.bg)}>
          <Icon className={cn('w-5 h-5', config.colour)} />
        </div>
        <div className={cn(
          'w-2 h-2 rounded-full',
          dept.is_active ? 'bg-accent-green animate-pulse' : 'bg-text-tertiary/30',
        )} />
      </div>

      {/* Name + role */}
      <h3 className="text-sm font-semibold text-text-primary mb-1">{dept.name}</h3>
      <p className="text-[11px] text-text-tertiary leading-relaxed line-clamp-2">{dept.role}</p>

      {/* Model tag */}
      {dept.model_primary && (
        <div className="mt-3 pt-2 border-t border-border/50">
          <p className="text-[10px] text-text-tertiary font-mono truncate">{dept.model_primary}</p>
        </div>
      )}
    </button>
  )
}

// ─── Department Detail View ──────────────────────────────────────────────

function DepartmentDetail({ deptId, onClose }: { deptId: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<DepartmentUpdates>({})
  const { isConnected } = useGatewayStatus()

  const modelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: isConnected,
    staleTime: 60000,
  })
  const models = modelsQuery.data?.models ?? []

  const { data, isLoading } = useQuery({
    queryKey: ['department', deptId],
    queryFn: () => getDepartment(deptId),
  })

  const mutation = useMutation({
    mutationFn: (updates: DepartmentUpdates) => updateDepartment(deptId, updates),
    onSuccess: (updatedDept) => {
      // Immediately update the cache with the returned data
      queryClient.setQueryData(['department', deptId], (old: any) => {
        if (!old) return old
        return { ...old, department: { ...old.department, ...updatedDept } }
      })
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      setEditing(false)
      setForm({})
    },
  })

  const dept = data?.department
  const stats = data?.stats
  const config = DEPT_CONFIG[deptId] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary', accent: 'border-border' }
  const Icon = config.icon

  if (isLoading || !dept) {
    return (
      <div className="space-y-4">
        <Card className="animate-pulse"><CardContent className="py-16" /></Card>
      </div>
    )
  }

  const startEdit = () => {
    setForm({
      model_primary: dept.model_primary ?? '',
      model_secondary: dept.model_secondary ?? '',
      token_budget: dept.token_budget,
      is_active: dept.is_active,
    })
    setEditing(true)
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Back + header */}
      <div className="flex items-center gap-3">
        <button onClick={onClose} className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className={cn('p-2 rounded-lg', config.bg)}>
          <Icon className={cn('w-5 h-5', config.colour)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-text-primary">{dept.name}</h2>
            <Badge variant={dept.is_active ? 'green' : 'default'} dot className="text-[10px]">
              {dept.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="text-xs text-text-tertiary truncate">{dept.role}</p>
        </div>
        {!editing && (
          <Button variant="secondary" size="sm" onClick={startEdit} className="shrink-0">
            <Settings2 className="w-3.5 h-3.5 mr-1.5" /> Configure
          </Button>
        )}
      </div>

      {/* Config panel */}
      {editing && (
        <Card className={cn('border-l-[3px]', config.accent)}>
          <CardContent className="py-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1.5">Primary Model</label>
                <select
                  value={form.model_primary ?? ''}
                  onChange={e => setForm({ ...form, model_primary: e.target.value || null })}
                  className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan transition-colors"
                >
                  <option value="">Inherit default</option>
                  {models.length > 0 ? models.map(m => (
                    <option key={m.id} value={m.id}>{m.name || m.id}</option>
                  )) : form.model_primary ? (
                    <option value={form.model_primary}>{form.model_primary}</option>
                  ) : null}
                </select>
                {models.length === 0 && <p className="text-[10px] text-accent-yellow mt-1">Gateway not connected — model list unavailable</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1.5">Secondary Model</label>
                <select
                  value={form.model_secondary ?? ''}
                  onChange={e => setForm({ ...form, model_secondary: e.target.value || null })}
                  className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-cyan transition-colors"
                >
                  <option value="">None</option>
                  {models.length > 0 ? models.map(m => (
                    <option key={m.id} value={m.id}>{m.name || m.id}</option>
                  )) : form.model_secondary ? (
                    <option value={form.model_secondary}>{form.model_secondary}</option>
                  ) : null}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label className="text-xs font-medium text-text-secondary block mb-1.5">Token Budget</label>
                <input
                  type="number"
                  value={form.token_budget ?? ''}
                  onChange={e => setForm({ ...form, token_budget: e.target.value ? parseInt(e.target.value) : null })}
                  placeholder="No limit"
                  className="w-full bg-bg-tertiary border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent-cyan transition-colors"
                />
              </div>
              <div className="pb-1">
                <Toggle
                  checked={form.is_active ?? dept.is_active}
                  onChange={v => setForm({ ...form, is_active: v })}
                  label="Department active"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="primary" size="sm" onClick={() => mutation.mutate(form)} disabled={mutation.isPending}>
                {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                Save Changes
              </Button>
              <Button variant="secondary" size="sm" onClick={() => { setEditing(false); setForm({}) }}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stats + Config summary grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3">
          <div className="flex items-center gap-1.5 mb-1">
            <ListTodo className={cn('w-3.5 h-3.5', config.colour)} />
            <span className="text-[10px] text-text-tertiary uppercase tracking-wider">Tasks</span>
          </div>
          <p className="text-xl font-bold text-text-primary">{stats?.tasks.total ?? 0}</p>
          {stats && stats.tasks.total > 0 ? (
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[10px]">
              {stats.tasks.completed > 0 && <span className="text-accent-green">{stats.tasks.completed} done</span>}
              {stats.tasks.in_progress > 0 && <span className="text-accent-cyan">{stats.tasks.in_progress} active</span>}
              {stats.tasks.queued > 0 && <span className="text-text-tertiary">{stats.tasks.queued} queued</span>}
            </div>
          ) : (
            <p className="text-[10px] text-text-tertiary mt-1">No tasks yet</p>
          )}
        </Card>

        <Card className="p-3">
          <div className="flex items-center gap-1.5 mb-1">
            <Zap className={cn('w-3.5 h-3.5', config.colour)} />
            <span className="text-[10px] text-text-tertiary uppercase tracking-wider">Tokens</span>
          </div>
          <p className="text-xl font-bold text-text-primary">{(stats?.tasks.tokens_used ?? 0).toLocaleString()}</p>
          {dept.token_budget ? (
            <div className="mt-1.5">
              <div className="h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all', config.bg.replace('/15', ''))}
                  style={{ width: `${Math.min(100, ((stats?.tasks.tokens_used ?? 0) / dept.token_budget) * 100)}%` }}
                />
              </div>
              <p className="text-[10px] text-text-tertiary mt-0.5">of {dept.token_budget.toLocaleString()}</p>
            </div>
          ) : (
            <p className="text-[10px] text-text-tertiary mt-1">No budget set</p>
          )}
        </Card>

        <Card className="p-3">
          <span className="text-[10px] text-text-tertiary uppercase tracking-wider">Primary</span>
          <p className="text-xs font-mono text-text-secondary mt-1 truncate">{dept.model_primary || 'Default'}</p>
        </Card>

        <Card className="p-3">
          <span className="text-[10px] text-text-tertiary uppercase tracking-wider">Secondary</span>
          <p className="text-xs font-mono text-text-secondary mt-1 truncate">{dept.model_secondary || 'None'}</p>
        </Card>
      </div>

      {/* Active projects */}
      {stats && stats.activeProjects.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <FolderKanban className={cn('w-4 h-4', config.colour)} />
              Active Projects
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 divide-y divide-border">
            {stats.activeProjects.map(p => (
              <div key={p.id} className="px-4 py-3 flex items-center justify-between hover:bg-bg-tertiary/30 transition-colors">
                <span className="text-sm text-text-primary font-medium">{p.name}</span>
                <Badge variant="cyan" className="text-[10px]">{p.stage}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────

export default function OrgChart() {
  const [selectedDept, setSelectedDept] = useState<string | null>(null)

  const { data: depts, isLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: listDepartments,
    refetchInterval: 60000,
  })

  const departmentsList = depts ?? []
  const activeCount = departmentsList.filter(d => d.is_active).length

  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description={selectedDept ? undefined : `${activeCount} of ${departmentsList.length} departments active`}
      />

      {selectedDept ? (
        <DepartmentDetail deptId={selectedDept} onClose={() => setSelectedDept(null)} />
      ) : (
        <div className="space-y-1">
          {/* CEO */}
          <LeadershipCard
            name="Paul"
            role="CEO"
            subtitle="Vision, priorities, product direction, approvals"
            icon={Crown}
          />
          <VerticalDash />

          {/* Dex */}
          <LeadershipCard
            name="Dex"
            role="Chief of Staff"
            subtitle="Orchestration, routing, quality control, memory"
            icon={Brain}
          />
          <VerticalDash />

          {/* Fan-out — horizontal dashed line */}
          <div className="flex justify-center">
            <div className="w-4/5 max-w-2xl h-px border-t border-dashed border-accent-cyan/30" />
          </div>

          {/* Drop lines + departments */}
          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3">
              {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-32" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
              {departmentsList.map(dept => (
                <div key={dept.id} className="flex flex-col items-center">
                  <div className="w-px h-4 border-l border-dashed border-accent-cyan/30" />
                  <DepartmentCard dept={dept} onClick={() => setSelectedDept(dept.id)} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </PageContainer>
  )
}
