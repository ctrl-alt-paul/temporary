/**
 * ProfileEditModal — modal for creating/editing scan profiles.
 */
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { cn } from '@/lib/utils'
import * as ProjectService from '@/services/ProjectService'
import type { ScanMode, ScanDepth, ScanProfile } from '@/services/ScanService'

const MODES: { value: ScanMode; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'competitive', label: 'Competitive' },
  { value: 'feature', label: 'Feature' },
]

const DEPTHS: { value: ScanDepth; label: string }[] = [
  { value: 'quick', label: 'Quick' },
  { value: 'deep', label: 'Deep' },
]

const SCHEDULES = [
  { value: '', label: 'Off' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

interface ProfileEditModalProps {
  open: boolean
  onClose: () => void
  onSave: (data: {
    name: string
    mode: ScanMode
    depth: ScanDepth
    config_json: string
    schedule: string | null
    budget_cap_usd: number
    model?: string | null
  }) => void
  profile?: ScanProfile | null
  isSaving: boolean
}

export function ProfileEditModal({ open, onClose, onSave, profile, isSaving }: ProfileEditModalProps) {
  const [name, setName] = useState('')
  const [mode, setMode] = useState<ScanMode>('open')
  const [depth, setDepth] = useState<ScanDepth>('quick')
  const [schedule, setSchedule] = useState('')
  const [budget, setBudget] = useState('0.50')
  const [model, setModel] = useState<string | null>(null)
  const [sectors, setSectors] = useState('')
  const [competitors, setCompetitors] = useState('')
  const [projectId, setProjectId] = useState('')

  const { data: projectData } = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: () => ProjectService.listPipelineProjects(),
    enabled: mode === 'feature',
    staleTime: 60_000,
  })
  const projects = projectData?.projects ?? []

  useEffect(() => {
    if (!open) return
    if (profile) {
      setName(profile.name)
      setMode(profile.mode)
      setDepth(profile.depth)
      setSchedule(profile.schedule ?? '')
      setBudget(String(profile.budget_cap_usd ?? 0.5))
      let cfg: Record<string, unknown> = {}
      try { cfg = typeof profile.config_json === 'string' ? JSON.parse(profile.config_json) : profile.config_json } catch { /* empty */ }
      setSectors(Array.isArray(cfg.sectors) ? (cfg.sectors as string[]).join(', ') : '')
      setCompetitors(Array.isArray(cfg.competitors) ? (cfg.competitors as string[]).join(', ') : '')
      setProjectId((cfg.project_id as string) ?? '')
      setModel((cfg.model as string) ?? null)
    } else {
      setName('')
      setMode('open')
      setDepth('quick')
      setSchedule('')
      setBudget('0.50')
      setModel(null)
      setSectors('')
      setCompetitors('')
      setProjectId('')
    }
  }, [open, profile])

  function handleSubmit() {
    if (!name.trim()) return
    let config: Record<string, unknown> = {}
    if (mode === 'open') {
      config = { sectors: sectors.split(',').map(s => s.trim()).filter(Boolean) }
    } else if (mode === 'competitive') {
      config = { competitors: competitors.split(',').map(s => s.trim()).filter(Boolean) }
    } else if (mode === 'feature') {
      config = { project_id: projectId }
    }
    if (model) config.model = model

    onSave({
      name: name.trim(),
      mode,
      depth,
      config_json: JSON.stringify(config),
      schedule: schedule || null,
      budget_cap_usd: parseFloat(budget) || 0.5,
      model,
    })
  }

  const selectClass = cn(
    'w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary',
    'focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 appearance-none cursor-pointer transition-colors',
    'pr-8 bg-[url(\'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20fill%3D%22%238888aa%22%20viewBox%3D%220%200%2024%2024%22%3E%3Cpath%20d%3D%22M7%2010l5%205%205-5z%22%2F%3E%3C%2Fsvg%3E\')] bg-no-repeat bg-[right_8px_center]',
  )

  const optionClass = 'bg-bg-secondary text-text-primary'

  return (
    <Modal open={open} onClose={onClose} title={profile ? 'Edit Profile' : 'New Profile'} size="md">
      <div className="space-y-4 p-1">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekly SaaS Scan" />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Mode</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as ScanMode)} className={selectClass}>
              {MODES.map(m => <option key={m.value} value={m.value} className={optionClass}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Depth</label>
            <select value={depth} onChange={(e) => setDepth(e.target.value as ScanDepth)} className={selectClass}>
              {DEPTHS.map(d => <option key={d.value} value={d.value} className={optionClass}>{d.label}</option>)}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Schedule</label>
            <select value={schedule} onChange={(e) => setSchedule(e.target.value)} className={selectClass}>
              {SCHEDULES.map(s => <option key={s.value} value={s.value} className={optionClass}>{s.label}</option>)}
            </select>
          </div>
          <Input label="Budget Cap ($/mo)" type="number" min={0} step={0.1} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </div>

        <ModelSelector label="Model" value={model} onChange={setModel} />

        {/* Mode-specific inputs */}
        {mode === 'open' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Sectors (comma-separated)</label>
            <textarea value={sectors} onChange={e => setSectors(e.target.value)} placeholder="e.g. developer tools, AI productivity"
              rows={2} className="w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 transition-colors resize-none" />
          </div>
        )}
        {mode === 'competitive' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Competitors (comma-separated)</label>
            <textarea value={competitors} onChange={e => setCompetitors(e.target.value)} placeholder="e.g. Linear, Notion, Jira"
              rows={2} className="w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 transition-colors resize-none" />
          </div>
        )}
        {mode === 'feature' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Project</label>
            <select value={projectId} onChange={e => setProjectId(e.target.value)} className={selectClass}>
              <option value="" className={optionClass}>Select a project...</option>
              {projects.map(p => <option key={p.id} value={p.id} className={optionClass}>{p.name}</option>)}
            </select>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} disabled={!name.trim() || isSaving} isLoading={isSaving}>
            {profile ? 'Update' : 'Create'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
