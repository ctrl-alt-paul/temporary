/**
 * Org Chart — visual company tree: CEO → Dex → Departments
 * Rich department cards with agent info, capabilities, and config modal.
 */
import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Badge } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import {
  Crown, Brain, Package, Palette, Code, TestTube2,
  Server, Megaphone, Save, Loader2, Settings2,
  FolderKanban, AlertCircle, X, CheckSquare, Square,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { listDepartments, getDepartment, updateDepartment } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import type { Department, DepartmentUpdates } from '@/services/DepartmentService'

// ─── Department Config ──────────────────────────────────────────────────

interface DeptConfig {
  icon: any
  colour: string
  colourHex: string
  bg: string
  iconBg: string
  glow: string
  agentName: string
  agentRole: string
  capabilities: string[]
}

const DEPT_CONFIG: Record<string, DeptConfig> = {
  product: {
    icon: Package, colour: 'text-accent-purple', colourHex: '#a855f7',
    bg: 'bg-accent-purple/10', iconBg: 'bg-accent-purple',
    glow: 'shadow-[0_0_30px_rgba(168,85,247,0.12)]',
    agentName: 'Product Agent', agentRole: 'Product Lead',
    capabilities: ['Brief analysis & requirements', 'User story breakdown', 'Feature prioritisation', 'Task plan creation', 'Acceptance criteria'],
  },
  design: {
    icon: Palette, colour: 'text-accent-magenta', colourHex: '#ec4899',
    bg: 'bg-accent-magenta/10', iconBg: 'bg-accent-magenta',
    glow: 'shadow-[0_0_30px_rgba(236,72,153,0.12)]',
    agentName: 'Design Agent', agentRole: 'Design Lead',
    capabilities: ['Visual design systems', 'Component design & states', 'Screen layouts & wireframes', 'Responsive specifications', 'Interaction design'],
  },
  engineering: {
    icon: Code, colour: 'text-accent-cyan', colourHex: '#00e5ff',
    bg: 'bg-accent-cyan/10', iconBg: 'bg-accent-cyan',
    glow: 'shadow-[0_0_30px_rgba(0,229,255,0.12)]',
    agentName: 'Engineering Agent', agentRole: 'Tech Lead',
    capabilities: ['Project scaffolding', 'Feature implementation', 'Test writing & verification', 'Architecture documentation', 'Integration & polish'],
  },
  qa: {
    icon: TestTube2, colour: 'text-accent-green', colourHex: '#4ade80',
    bg: 'bg-accent-green/10', iconBg: 'bg-accent-green',
    glow: 'shadow-[0_0_30px_rgba(74,222,128,0.12)]',
    agentName: 'QA Agent', agentRole: 'QA Lead',
    capabilities: ['Functional testing', 'Cross-device verification', 'Edge case testing', 'Performance testing', 'Regression checks'],
  },
  ops: {
    icon: Server, colour: 'text-accent-yellow', colourHex: '#facc15',
    bg: 'bg-accent-yellow/10', iconBg: 'bg-accent-yellow',
    glow: 'shadow-[0_0_30px_rgba(250,204,21,0.12)]',
    agentName: 'Ops Agent', agentRole: 'Ops Lead',
    capabilities: ['Deployment & publishing', 'Service configuration', 'Infrastructure setup', 'Monitoring & alerts', 'DNS & domain management'],
  },
  marketing: {
    icon: Megaphone, colour: 'text-accent-red', colourHex: '#f87171',
    bg: 'bg-accent-red/10', iconBg: 'bg-accent-red',
    glow: 'shadow-[0_0_30px_rgba(248,113,113,0.12)]',
    agentName: 'Marketing Agent', agentRole: 'Marketing Lead',
    capabilities: ['Launch copy & messaging', 'Landing page content', 'Social media strategy', 'Product announcements', 'User acquisition planning'],
  },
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

function VLine({ h = 40 }: { h?: number }) {
  return (
    <div className="flex justify-center" style={{ height: h }}>
      <div className="w-px h-full" style={{ borderLeft: '2px dashed rgba(0, 229, 255, 0.2)' }} />
    </div>
  )
}

function Dot() {
  return (
    <div className="flex justify-center">
      <div className="w-3 h-3 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
    </div>
  )
}

// ─── Leadership Cards ────────────────────────────────────────────────────

function LeaderCard({ name, role, subtitle, icon: Icon, badgeColour, iconBg, model }: {
  name: string; role: string; subtitle: string; icon: any
  badgeColour: string; iconBg: string; model?: string
}) {
  return (
    <div className="flex justify-center">
      <div className="relative w-full max-w-lg">
        {/* Role badge */}
        <div className="flex justify-center mb-[-12px] relative z-10">
          <span className={cn('px-4 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.15em] border', badgeColour)}>
            {role}
          </span>
        </div>

        {/* Card */}
        <div className="rounded-xl border border-border bg-bg-secondary px-6 py-5 pt-6" style={{ boxShadow: '0 8px 40px rgba(0,0,0,0.3)' }}>
          <div className="flex items-center gap-5">
            <div className={cn('w-14 h-14 rounded-xl flex items-center justify-center shrink-0', iconBg)}>
              <Icon className="w-7 h-7 text-bg-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3">
                <p className="text-xl font-bold text-text-primary">{name}</p>
                <Badge variant="green" dot className="text-[10px]">Active</Badge>
              </div>
              <p className="text-sm text-text-tertiary mt-0.5">{subtitle}</p>
              {model && <p className="text-xs font-mono text-accent-cyan mt-1.5">{model}</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Department Card ─────────────────────────────────────────────────────

function DepartmentCard({ dept, onConfigOpen }: {
  dept: Department; onConfigOpen: () => void
}) {
  const config = DEPT_CONFIG[dept.id] ?? DEPT_CONFIG.product
  const Icon = config.icon

  const detailQuery = useQuery({
    queryKey: ['department', dept.id],
    queryFn: () => getDepartment(dept.id),
    staleTime: 30000,
  })
  const stats = detailQuery.data?.stats
  const taskCount = stats?.tasks.total ?? 0
  const activeCount = (stats?.tasks.in_progress ?? 0) + (stats?.tasks.queued ?? 0)

  // Model display
  const modelShort = dept.model_primary ? dept.model_primary.split('/').pop() : 'Default'
  const modelProvider = dept.model_primary ? dept.model_primary.split('/')[0] : null

  return (
    <div className="flex flex-col items-center">
      {/* Drop line */}
      <div className="w-px h-8" style={{ borderLeft: '2px dashed rgba(0, 229, 255, 0.2)' }} />
      <div className="w-3 h-3 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15 -mt-px" />

      {/* Card */}
      <div className={cn(
        'w-full rounded-xl border border-border/60 bg-bg-secondary overflow-hidden mt-2',
        dept.is_active && config.glow,
        !dept.is_active && 'opacity-40',
      )} style={{ boxShadow: dept.is_active ? undefined : 'none' }}>

        {/* Header: icon + name + active badge */}
        <div className="px-5 pt-5 pb-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', config.iconBg)}>
                <Icon className="w-5 h-5 text-bg-primary" />
              </div>
              <div>
                <h3 className={cn('text-base font-bold', config.colour)}>{dept.name}</h3>
                <p className="text-[10px] text-text-tertiary uppercase tracking-[0.12em] font-medium">Department</p>
              </div>
            </div>
            {taskCount > 0 && (
              <Badge variant="cyan" className="text-[10px] shrink-0">{activeCount} active</Badge>
            )}
          </div>
        </div>

        {/* Agent info panel */}
        <div className="mx-4 mb-4 rounded-lg bg-bg-tertiary/60 border border-border/40 px-4 py-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded bg-bg-primary border border-border flex items-center justify-center">
                <Icon className={cn('w-3 h-3', config.colour)} />
              </div>
              <div>
                <p className="text-sm font-semibold text-text-primary">{config.agentName}</p>
                <p className="text-[10px] text-text-tertiary">{config.agentRole}</p>
              </div>
            </div>
            <Badge variant={dept.is_active ? 'green' : 'default'} dot className="text-[10px]">
              {dept.is_active ? 'Active' : 'Idle'}
            </Badge>
          </div>

          {/* Model */}
          <div className="flex items-center gap-1.5 mt-2">
            <span className="text-[10px] text-text-tertiary">Model:</span>
            <span className={cn('text-xs font-mono font-semibold', config.colour)}>{modelShort}</span>
          </div>

          {/* Stats row */}
          <div className="flex items-center gap-3 mt-2 text-[10px] text-text-tertiary">
            {stats && stats.tasks.completed > 0 && (
              <span>✓ {stats.tasks.completed} done</span>
            )}
            {stats && stats.tasks.in_progress > 0 && (
              <span className="text-accent-cyan">● {stats.tasks.in_progress} running</span>
            )}
            {stats && taskCount > 0 && (
              <span>#{dept.id}</span>
            )}
          </div>
        </div>

        {/* Capabilities */}
        <div className="px-5 pb-4">
          <p className="text-[9px] font-bold text-text-tertiary uppercase tracking-[0.15em] mb-2">Capabilities</p>
          <div className="space-y-1.5">
            {config.capabilities.map((cap, i) => (
              <div key={i} className="flex items-center gap-2">
                <CheckSquare className="w-3.5 h-3.5 text-accent-green shrink-0" />
                <span className="text-xs text-text-secondary">{cap}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Active projects */}
        {stats && stats.activeProjects.length > 0 && (
          <div className="px-5 pb-4 border-t border-border/30 pt-3">
            <p className="text-[9px] font-bold text-text-tertiary uppercase tracking-[0.15em] mb-2">Projects</p>
            {stats.activeProjects.map(p => (
              <div key={p.id} className="flex items-center gap-2 mb-1">
                <FolderKanban className="w-3 h-3 text-text-tertiary" />
                <span className="text-xs text-text-secondary">{p.name}</span>
                <Badge variant="cyan" className="text-[8px]">{p.stage}</Badge>
              </div>
            ))}
          </div>
        )}

        {/* Configure button */}
        <div className="px-4 pb-4">
          <button onClick={onConfigOpen}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium w-full justify-center',
              'border border-border/60 text-text-tertiary',
              'hover:text-text-primary hover:border-border hover:bg-bg-tertiary/50 transition-all',
            )}>
            <Settings2 className="w-3.5 h-3.5" /> Configure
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
  const config = DEPT_CONFIG[dept.id] ?? DEPT_CONFIG.product
  const Icon = config.icon

  const [form, setForm] = useState<DepartmentUpdates>({
    model_primary: dept.model_primary || null,
    model_secondary: dept.model_secondary || null,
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
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center', config.iconBg)}>
                <Icon className="w-4 h-4 text-bg-primary" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-text-primary">{dept.name} Configuration</h3>
                <p className="text-[10px] text-text-tertiary">{config.agentRole}</p>
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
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

  // Split into rows of 3
  const topRow = departmentsList.slice(0, 3)
  const bottomRow = departmentsList.slice(3)

  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description={`${activeCount} of ${departmentsList.length} departments active`}
      />

      <div className="space-y-0 pb-8">
        {/* ── CEO ── */}
        <LeaderCard
          name="Paul" role="Founder & CEO"
          subtitle="Vision, priorities, product direction, approvals"
          icon={Crown}
          iconBg="bg-accent-amber"
          badgeColour="bg-accent-amber/15 text-accent-amber border-accent-amber/30"
        />
        <VLine h={48} />
        <Dot />
        <VLine h={24} />

        {/* ── Dex ── */}
        <LeaderCard
          name="Dex" role="Chief of Staff"
          subtitle="Orchestration, routing, quality control, memory"
          icon={Brain}
          iconBg="bg-accent-cyan"
          badgeColour="bg-accent-cyan/15 text-accent-cyan border-accent-cyan/30"
          model="anthropic/claude-sonnet-4-6"
        />
        <VLine h={48} />
        <Dot />
        <VLine h={16} />

        {/* ── Departments label ── */}
        <div className="flex justify-center">
          <span className="px-5 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/25">
            Departments
          </span>
        </div>

        {/* ── Horizontal fan-out bar ── */}
        <div className="flex justify-center mt-3">
          <div className="relative" style={{ width: '90%', maxWidth: '1100px' }}>
            <div className="w-full h-px" style={{ borderTop: '2px dashed rgba(0, 229, 255, 0.2)' }} />
            {/* Endpoint dots */}
            <div className="absolute -left-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
            <div className="absolute -right-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
            {/* Center dot */}
            <div className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
          </div>
        </div>

        {/* ── Department Cards — Top Row ── */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mt-0 px-2">
            {[0, 1, 2].map(i => <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-72" />)}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-0 mt-0 px-2">
              {topRow.map(dept => (
                <DepartmentCard key={dept.id} dept={dept} onConfigOpen={() => setConfigDept(dept)} />
              ))}
            </div>

            {/* Connection between rows */}
            {bottomRow.length > 0 && (
              <>
                <div className="flex justify-center mt-2">
                  <div className="relative" style={{ width: '90%', maxWidth: '1100px' }}>
                    <div className="w-full h-px" style={{ borderTop: '2px dashed rgba(0, 229, 255, 0.2)' }} />
                    <div className="absolute -left-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                    <div className="absolute -right-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                    <div className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-0 mt-0 px-2">
                  {bottomRow.map(dept => (
                    <DepartmentCard key={dept.id} dept={dept} onConfigOpen={() => setConfigDept(dept)} />
                  ))}
                </div>
              </>
            )}
          </>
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
