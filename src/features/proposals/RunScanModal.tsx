import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Radar, Swords, Layers } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { ModelSelector } from '@/components/ui/ModelSelector'
import { cn } from '@/lib/utils'
import * as ProjectService from '@/services/ProjectService'
import type { ScanMode, ScanDepth } from '@/services/ScanService'

interface RunScanModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (mode: ScanMode, depth: ScanDepth, config: Record<string, unknown>, model?: string | null) => void
  isSubmitting: boolean
}

const MODES: { value: ScanMode; label: string; icon: typeof Radar; desc: string }[] = [
  { value: 'open', label: 'Open', icon: Radar, desc: 'Scan sectors for market gaps' },
  { value: 'competitive', label: 'Competitive', icon: Swords, desc: 'Analyse competitor weaknesses' },
  { value: 'feature', label: 'Feature', icon: Layers, desc: 'Find features for a project' },
]

const DEPTHS: { value: ScanDepth; label: string; cost: string }[] = [
  { value: 'quick', label: 'Quick', cost: '~$0.05' },
  { value: 'deep', label: 'Deep', cost: '~$0.15' },
]

export function RunScanModal({ open, onClose, onSubmit, isSubmitting }: RunScanModalProps) {
  const [mode, setMode] = useState<ScanMode>('open')
  const [depth, setDepth] = useState<ScanDepth>('quick')
  const [sectors, setSectors] = useState('')
  const [competitors, setCompetitors] = useState('')
  const [projectId, setProjectId] = useState('')
  const [model, setModel] = useState<string | null>(null)

  // Fetch projects for feature scan mode
  const { data: projectData } = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: () => ProjectService.listPipelineProjects(),
    enabled: mode === 'feature',
    staleTime: 60_000,
  })

  const projects = projectData?.projects ?? []

  // Auto-select first project when switching to feature mode
  useEffect(() => {
    if (mode === 'feature' && !projectId && projects.length > 0) {
      setProjectId(projects[0].id)
    }
  }, [mode, projectId, projects])

  function handleSubmit() {
    let config: Record<string, unknown> = {}

    if (mode === 'open') {
      const sectorList = sectors.split(',').map(s => s.trim()).filter(Boolean)
      if (sectorList.length === 0) return
      config = { sectors: sectorList }
    } else if (mode === 'competitive') {
      const compList = competitors.split(',').map(s => s.trim()).filter(Boolean)
      if (compList.length === 0) return
      config = { competitors: compList }
    } else if (mode === 'feature') {
      if (!projectId) return
      config = { project_id: projectId }
    }

    onSubmit(mode, depth, config, model)
  }

  const isValid =
    (mode === 'open' && sectors.trim().length > 0) ||
    (mode === 'competitive' && competitors.trim().length > 0) ||
    (mode === 'feature' && projectId.length > 0)

  return (
    <Modal open={open} onClose={onClose} title="Run Discovery Scan" size="md">
      <div className="space-y-5 p-1">
        {/* Mode selector */}
        <div>
          <label className="text-xs font-medium text-text-secondary mb-2 block">Scan Mode</label>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map(m => {
              const Icon = m.icon
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border px-3 py-3 text-xs transition-colors',
                    mode === m.value
                      ? 'border-accent-cyan bg-accent-cyan/10 text-accent-cyan'
                      : 'border-border text-text-tertiary hover:border-text-secondary'
                  )}
                >
                  <Icon size={18} />
                  <span className="font-medium">{m.label}</span>
                  <span className="text-[10px] text-text-tertiary leading-tight text-center">{m.desc}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Depth selector */}
        <div>
          <label className="text-xs font-medium text-text-secondary mb-2 block">Depth</label>
          <div className="flex gap-3">
            {DEPTHS.map(d => (
              <label
                key={d.value}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-4 py-2 text-xs cursor-pointer transition-colors',
                  depth === d.value
                    ? 'border-accent-cyan bg-accent-cyan/10 text-text-primary'
                    : 'border-border text-text-tertiary hover:border-text-secondary'
                )}
              >
                <input
                  type="radio"
                  name="depth"
                  value={d.value}
                  checked={depth === d.value}
                  onChange={() => setDepth(d.value)}
                  className="sr-only"
                />
                <span className="font-medium">{d.label}</span>
                <span className="text-text-tertiary">{d.cost}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Mode-specific config */}
        {mode === 'open' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">
              Sectors <span className="text-text-tertiary">(comma-separated)</span>
            </label>
            <textarea
              value={sectors}
              onChange={e => setSectors(e.target.value)}
              placeholder="e.g. developer tools, AI productivity, fintech"
              rows={3}
              className="w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 transition-colors resize-none"
            />
          </div>
        )}

        {mode === 'competitive' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">
              Competitors <span className="text-text-tertiary">(comma-separated)</span>
            </label>
            <textarea
              value={competitors}
              onChange={e => setCompetitors(e.target.value)}
              placeholder="e.g. Linear, Notion, Jira"
              rows={3}
              className="w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 transition-colors resize-none"
            />
          </div>
        )}

        {mode === 'feature' && (
          <div>
            <label className="text-xs font-medium text-text-secondary mb-1.5 block">Project</label>
            <select
              value={projectId}
              onChange={e => setProjectId(e.target.value)}
              className={cn(
                'w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary',
                'focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50',
                'appearance-none cursor-pointer transition-colors',
                'pr-8 bg-[url(\'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20fill%3D%22%238888aa%22%20viewBox%3D%220%200%2024%2024%22%3E%3Cpath%20d%3D%22M7%2010l5%205%205-5z%22%2F%3E%3C%2Fsvg%3E\')] bg-no-repeat bg-[right_8px_center]',
              )}
            >
              <option value="" className="bg-bg-secondary text-text-primary">Select a project...</option>
              {projects.map(p => (
                <option key={p.id} value={p.id} className="bg-bg-secondary text-text-primary">{p.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Model selector */}
        <ModelSelector label="Model" value={model} onChange={setModel} />

        {/* Submit */}
        <div className="flex justify-end pt-2">
          <Button
            onClick={handleSubmit}
            disabled={!isValid || isSubmitting}
            isLoading={isSubmitting}
          >
            {isSubmitting ? 'Starting...' : 'Run Scan'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
