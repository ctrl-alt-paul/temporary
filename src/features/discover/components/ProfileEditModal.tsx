/**
 * ProfileEditModal — modal for creating/editing scan profiles.
 */
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { ModelSelector } from '@/components/ui/ModelSelector'
import * as ProjectService from '@/services/ProjectService'
import type { ScanMode, ScanDepth, ScanProfile } from '@/services/ScanService'

const MODE_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'competitive', label: 'Competitive' },
  { value: 'feature', label: 'Feature' },
]

const DEPTH_OPTIONS = [
  { value: 'quick', label: 'Quick' },
  { value: 'deep', label: 'Deep' },
]

const SCHEDULE_OPTIONS = [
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

  const projectOptions = [
    { value: '', label: 'Select a project...' },
    ...projects.map(p => ({ value: p.id, label: p.name })),
  ]

  return (
    <Modal open={open} onClose={onClose} title={profile ? 'Edit Profile' : 'New Profile'} size="md">
      <div className="space-y-4 p-1 overflow-y-auto">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekly SaaS Scan" />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Mode"
            value={mode}
            onChange={(v) => setMode(v as ScanMode)}
            options={MODE_OPTIONS}
          />
          <Select
            label="Depth"
            value={depth}
            onChange={(v) => setDepth(v as ScanDepth)}
            options={DEPTH_OPTIONS}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Schedule"
            value={schedule}
            onChange={setSchedule}
            options={SCHEDULE_OPTIONS}
          />
          <Input label="Budget Cap ($/mo)" type="number" min={0} step={0.1} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </div>

        <ModelSelector label="Model" value={model} onChange={setModel} />

        {/* Mode-specific inputs */}
        {mode === 'open' && (
          <Textarea
            label="Sectors (comma-separated)"
            value={sectors}
            onChange={e => setSectors(e.target.value)}
            placeholder="e.g. developer tools, AI productivity"
            rows={2}
          />
        )}
        {mode === 'competitive' && (
          <Textarea
            label="Competitors (comma-separated)"
            value={competitors}
            onChange={e => setCompetitors(e.target.value)}
            placeholder="e.g. Linear, Notion, Jira"
            rows={2}
          />
        )}
        {mode === 'feature' && (
          <Select
            label="Project"
            value={projectId}
            onChange={setProjectId}
            options={projectOptions}
            placeholder="Select a project..."
          />
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="w-full sm:w-auto min-h-[44px] sm:min-h-0">Cancel</Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} disabled={!name.trim() || isSaving} isLoading={isSaving} className="w-full sm:w-auto min-h-[44px] sm:min-h-0">
            {profile ? 'Update' : 'Create'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
