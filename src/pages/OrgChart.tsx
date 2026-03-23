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
  Server, Megaphone, X, Save, Loader2, ChevronRight,
  Settings2, ListTodo, FolderKanban, Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { listDepartments, getDepartment, updateDepartment } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Department, DepartmentStats, DepartmentUpdates } from '@/services/DepartmentService'

// ─── Department icon + colour mapping ────────────────────────────────────

const DEPT_CONFIG: Record<string, { icon: any; colour: string; bg: string }> = {
  product:     { icon: Package,    colour: 'text-accent-purple', bg: 'bg-accent-purple/20' },
  design:      { icon: Palette,    colour: 'text-accent-magenta', bg: 'bg-accent-magenta/20' },
  engineering: { icon: Code,       colour: 'text-accent-cyan', bg: 'bg-accent-cyan/20' },
  qa:          { icon: TestTube2,  colour: 'text-accent-green', bg: 'bg-accent-green/20' },
  ops:         { icon: Server,     colour: 'text-accent-yellow', bg: 'bg-accent-yellow/20' },
  marketing:   { icon: Megaphone,  colour: 'text-accent-red', bg: 'bg-accent-red/20' },
}

// ─── Connection Line SVG ─────────────────────────────────────────────────

function ConnectionLine({ className }: { className?: string }) {
  return (
    <div className={cn('flex justify-center', className)}>
      <div className="w-px h-6 bg-accent-cyan/30" style={{ backgroundImage: 'repeating-linear-gradient(to bottom, transparent, transparent 3px, var(--color-accent-cyan) 3px, var(--color-accent-cyan) 6px)' }} />
    </div>
  )
}

// ─── Leadership Cards ────────────────────────────────────────────────────

function LeadershipCard({ name, role, subtitle, icon: Icon }: {
  name: string; role: string; subtitle: string; icon: any
}) {
  return (
    <Card accent="amber" glow className="w-full max-w-xs mx-auto">
      <CardContent className="py-3 px-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-accent-amber/20 rounded-lg shrink-0">
            <Icon className="w-5 h-5 text-accent-amber" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">{name}</p>
            <p className="text-xs text-accent-amber font-medium">{role}</p>
            <p className="text-[10px] text-text-tertiary mt-0.5">{subtitle}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ─── Department Card ─────────────────────────────────────────────────────

function DepartmentCard({ dept, onClick }: { dept: Department; onClick: () => void }) {
  const config = DEPT_CONFIG[dept.id] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary' }
  const Icon = config.icon

  return (
    <Card
      className={cn(
        'cursor-pointer transition-all hover:border-accent-cyan/30',
        dept.is_active && 'shadow-[0_0_8px_rgba(0,255,255,0.08)]',
        !dept.is_active && 'opacity-50',
      )}
      onClick={onClick}
    >
      <CardContent className="py-3 px-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className={cn('p-1.5 rounded-lg', config.bg)}>
              <Icon className={cn('w-4 h-4', config.colour)} />
            </div>
            <h3 className="text-sm font-semibold text-text-primary">{dept.name}</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant={dept.is_active ? 'green' : 'default'} dot className="text-[10px]">
              {dept.is_active ? 'Active' : 'Inactive'}
            </Badge>
            <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
          </div>
        </div>
        <p className="text-xs text-text-tertiary line-clamp-2">{dept.role}</p>
        {dept.model_primary && (
          <p className="text-[10px] text-text-tertiary mt-1.5 font-mono">{dept.model_primary}</p>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Department Detail Panel ─────────────────────────────────────────────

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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['department', deptId] })
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      setEditing(false)
      setForm({})
    },
  })

  const dept = data?.department
  const stats = data?.stats
  const config = DEPT_CONFIG[deptId] ?? { icon: Package, colour: 'text-text-secondary', bg: 'bg-bg-tertiary' }
  const Icon = config.icon

  if (isLoading || !dept) {
    return (
      <Card className="animate-pulse">
        <CardContent className="py-16 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-text-tertiary mx-auto" />
        </CardContent>
      </Card>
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
    <div className="space-y-4">
      {/* Header */}
      <Card>
        <CardContent className="py-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className={cn('p-2.5 rounded-xl', config.bg)}>
                <Icon className={cn('w-6 h-6', config.colour)} />
              </div>
              <div>
                <h2 className="text-base font-semibold text-text-primary">{dept.name}</h2>
                <p className="text-xs text-text-secondary mt-0.5">{dept.role}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!editing && (
                <Button variant="secondary" size="sm" onClick={startEdit}>
                  <Settings2 className="w-3.5 h-3.5 mr-1" /> Configure
                </Button>
              )}
              <button onClick={onClose} className="p-1 text-text-tertiary hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit form */}
      {editing && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Configuration</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="text-xs text-text-tertiary block mb-1">Primary Model</label>
              <select
                value={form.model_primary ?? ''}
                onChange={e => setForm({ ...form, model_primary: e.target.value || null })}
                className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-1.5 text-sm text-text-primary focus:outline-none focus:border-accent-cyan"
              >
                <option value="">None (inherit default)</option>
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.name || m.id}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-text-tertiary block mb-1">Secondary Model (cheaper tasks)</label>
              <select
                value={form.model_secondary ?? ''}
                onChange={e => setForm({ ...form, model_secondary: e.target.value || null })}
                className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-1.5 text-sm text-text-primary focus:outline-none focus:border-accent-cyan"
              >
                <option value="">None</option>
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.name || m.id}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-text-tertiary block mb-1">Token Budget</label>
              <input
                type="number"
                value={form.token_budget ?? ''}
                onChange={e => setForm({ ...form, token_budget: e.target.value ? parseInt(e.target.value) : null })}
                placeholder="No limit"
                className="w-full bg-bg-tertiary border border-border rounded-md px-3 py-1.5 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent-cyan"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_active ?? dept.is_active}
                onChange={e => setForm({ ...form, is_active: e.target.checked })}
                className="rounded border-border bg-bg-tertiary text-accent-cyan focus:ring-accent-cyan"
              />
              <label className="text-xs text-text-secondary">Department active</label>
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="primary" size="sm" onClick={() => mutation.mutate(form)} disabled={mutation.isPending}>
                {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Save className="w-3.5 h-3.5 mr-1" />}
                Save
              </Button>
              <Button variant="secondary" size="sm" onClick={() => { setEditing(false); setForm({}) }}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-3">
            <div className="flex items-center gap-2 mb-1">
              <ListTodo className="w-4 h-4 text-text-tertiary" />
              <span className="text-xs text-text-tertiary">Tasks</span>
            </div>
            <p className="text-lg font-semibold text-text-primary">{stats.tasks.total}</p>
            <div className="flex gap-2 mt-1 text-[10px] text-text-tertiary">
              {stats.tasks.completed > 0 && <span className="text-accent-green">{stats.tasks.completed} done</span>}
              {stats.tasks.in_progress > 0 && <span className="text-accent-cyan">{stats.tasks.in_progress} active</span>}
              {stats.tasks.queued > 0 && <span>{stats.tasks.queued} queued</span>}
            </div>
          </Card>
          <Card className="p-3">
            <div className="flex items-center gap-2 mb-1">
              <Zap className="w-4 h-4 text-text-tertiary" />
              <span className="text-xs text-text-tertiary">Tokens Used</span>
            </div>
            <p className="text-lg font-semibold text-text-primary">{stats.tasks.tokens_used.toLocaleString()}</p>
            {dept.token_budget && (
              <div className="mt-1">
                <div className="h-1 bg-bg-tertiary rounded-full overflow-hidden">
                  <div className="h-full bg-accent-cyan rounded-full" style={{ width: `${Math.min(100, (stats.tasks.tokens_used / dept.token_budget) * 100)}%` }} />
                </div>
                <p className="text-[10px] text-text-tertiary mt-0.5">of {dept.token_budget.toLocaleString()} budget</p>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Active projects */}
      {stats && stats.activeProjects.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-sm flex items-center gap-2"><FolderKanban className="w-4 h-4" /> Active Projects</CardTitle></CardHeader>
          <CardContent className="p-0 divide-y divide-border">
            {stats.activeProjects.map(p => (
              <div key={p.id} className="px-4 py-2.5 flex items-center justify-between">
                <span className="text-xs text-text-primary font-medium">{p.name}</span>
                <Badge variant="cyan" className="text-[10px]">{p.stage}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Model info (read-only summary when not editing) */}
      {!editing && (
        <Card className="p-3">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-text-tertiary mb-0.5">Primary Model</p>
              <p className="text-text-secondary font-mono">{dept.model_primary || '—'}</p>
            </div>
            <div>
              <p className="text-text-tertiary mb-0.5">Secondary Model</p>
              <p className="text-text-secondary font-mono">{dept.model_secondary || '—'}</p>
            </div>
            <div>
              <p className="text-text-tertiary mb-0.5">Token Budget</p>
              <p className="text-text-secondary">{dept.token_budget ? dept.token_budget.toLocaleString() : 'No limit'}</p>
            </div>
            <div>
              <p className="text-text-tertiary mb-0.5">Status</p>
              <Badge variant={dept.is_active ? 'green' : 'default'} dot>{dept.is_active ? 'Active' : 'Inactive'}</Badge>
            </div>
          </div>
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

  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description="Company structure and department configuration"
      />

      {selectedDept ? (
        <DepartmentDetail deptId={selectedDept} onClose={() => setSelectedDept(null)} />
      ) : (
        <div className="space-y-2">
          {/* CEO */}
          <LeadershipCard
            name="Paul"
            role="CEO"
            subtitle="Vision, priorities, approvals"
            icon={Crown}
          />
          <ConnectionLine />

          {/* Dex */}
          <LeadershipCard
            name="Dex"
            role="Chief of Staff"
            subtitle="Orchestration, routing, quality control"
            icon={Brain}
          />
          <ConnectionLine />

          {/* Fan-out line */}
          <div className="flex justify-center">
            <div className="w-3/4 max-w-2xl h-px bg-accent-cyan/30" style={{ backgroundImage: 'repeating-linear-gradient(to right, transparent, transparent 4px, var(--color-accent-cyan) 4px, var(--color-accent-cyan) 8px)' }} />
          </div>

          {/* Departments grid */}
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">
              {[0, 1, 2, 3, 4, 5].map(i => (
                <Card key={i} className="animate-pulse"><CardContent className="py-12" /></Card>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">
              {departmentsList.map(dept => (
                <DepartmentCard
                  key={dept.id}
                  dept={dept}
                  onClick={() => setSelectedDept(dept.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </PageContainer>
  )
}
