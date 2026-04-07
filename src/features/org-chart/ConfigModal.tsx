/**
 * @module components/org/ConfigModal
 * Department configuration modal — model selection, token budget, active toggle.
 */
import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X, AlertCircle, Save, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'
import { updateDepartment } from '@/services/DepartmentService'
import type { Department, DepartmentUpdates } from '@/services/DepartmentService'
import { listModels } from '@/services/ModelService'
import { DEPT_CONFIG } from '@/config/departmentConfig'

/** Model selector dropdown used within the config modal. */
function ModelSelector({ value, onChange, models, loading, label, placeholder }: {
  value: string | null; onChange: (v: string | null) => void
  models: { id: string; name: string }[]
  loading?: boolean; label: string; placeholder: string
}) {
  const safeModels = models || []
  const optionList = [...safeModels]
  if (value && !safeModels.some(m => m.id === value)) {
    optionList.unshift({ id: value, name: value })
  }

  return (
    <div>
      <label className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider block mb-1">{label}</label>
      <select value={value ?? ''} onChange={e => onChange(e.target.value || null)}
        disabled={loading}
        className="w-full bg-bg-primary border border-border rounded-lg px-3 py-2 text-xs text-text-primary font-mono focus:outline-none focus:border-accent-cyan/50 transition-colors disabled:opacity-50">
        <option value="">{loading ? 'Loading models...' : placeholder}</option>
        {optionList.map(m => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
    </div>
  )
}

/** Toggle switch for the config modal. */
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

/** Department configuration modal with model selectors and active toggle. */
export function ConfigModal({ dept, onClose }: {
  dept: Department
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const config = DEPT_CONFIG[dept.id] ?? DEPT_CONFIG.product
  const Icon = config.icon

  const [models, setModels] = useState<{ id: string; name: string }[]>([])
  const [modelsLoading, setModelsLoading] = useState(true)
  useEffect(() => {
    listModels()
      .then(data => {
        setModels((data.models || []).map(m => ({ id: m.id, name: m.name ?? m.id })))
        setModelsLoading(false)
      })
      .catch(() => {
        setModelsLoading(false)
      })
  }, [])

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
                models={models} loading={modelsLoading} label="Primary Model" placeholder="Inherit default" />
              <ModelSelector value={form.model_secondary as string | null} onChange={v => setForm({ ...form, model_secondary: v })}
                models={models} loading={modelsLoading} label="Secondary Model" placeholder="None" />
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
