import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Radar, Swords, Layers } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { TagInput } from '@/components/ui/TagInput'
import { Checkbox } from '@/components/ui/Checkbox'
import { ToggleSwitch } from '@/components/ui/ToggleSwitch'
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

interface CompetitorRow {
  name: string
  website: string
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

const FOCUS_AREAS = [
  { value: 'ux', label: 'UX' },
  { value: 'monetisation', label: 'Monetisation' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'performance', label: 'Performance' },
  { value: 'mobile', label: 'Mobile' },
] as const

export function RunScanModal({ open, onClose, onSubmit, isSubmitting }: RunScanModalProps) {
  const [mode, setMode] = useState<ScanMode>('open')
  const [depth, setDepth] = useState<ScanDepth>('quick')
  const [model, setModel] = useState<string | null>(null)

  // Open scan state
  const [sectors, setSectors] = useState<string[]>([])
  const [geoFocus, setGeoFocus] = useState('')
  const [userType, setUserType] = useState('')
  const [sources, setSources] = useState({ web: true, reddit: true, hn: true, producthunt: true })

  // Competitive scan state
  const [competitors, setCompetitors] = useState<CompetitorRow[]>([{ name: '', website: '' }])
  const [analysePricing, setAnalysePricing] = useState(true)
  const [analyseFeatures, setAnalyseFeatures] = useState(true)
  const [analyseReviews, setAnalyseReviews] = useState(true)

  // Feature scan state
  const [projectId, setProjectId] = useState('')
  const [focusAreas, setFocusAreas] = useState<string[]>([])

  const { data: projectData } = useQuery({
    queryKey: ['pipeline-projects'],
    queryFn: () => ProjectService.listPipelineProjects(),
    enabled: mode === 'feature',
    staleTime: 60_000,
  })
  const projects = projectData?.projects ?? []

  useEffect(() => {
    if (mode === 'feature' && !projectId && projects.length > 0) {
      setProjectId(projects[0].id)
    }
  }, [mode, projectId, projects])

  function handleSubmit() {
    let config: Record<string, unknown> = {}

    if (mode === 'open') {
      if (sectors.length === 0) return
      config = {
        sectors,
        geographic_focus: geoFocus || null,
        user_type: userType || null,
        sources,
      }
    } else if (mode === 'competitive') {
      const validComps = competitors.filter(c => c.name.trim())
      if (validComps.length === 0) return
      config = {
        competitors: validComps.map(c => ({
          name: c.name.trim(),
          website: c.website.trim() || null,
        })),
        analyse_pricing: analysePricing,
        analyse_features: analyseFeatures,
        analyse_reviews: analyseReviews,
      }
    } else if (mode === 'feature') {
      if (!projectId) return
      config = {
        project_id: projectId,
        focus_areas: focusAreas,
      }
    }

    onSubmit(mode, depth, config, model)
  }

  function addCompetitorRow() {
    setCompetitors([...competitors, { name: '', website: '' }])
  }

  function updateCompetitor(index: number, field: keyof CompetitorRow, value: string) {
    const updated = [...competitors]
    updated[index] = { ...updated[index], [field]: value }
    setCompetitors(updated)
  }

  function removeCompetitor(index: number) {
    if (competitors.length <= 1) return
    setCompetitors(competitors.filter((_, i) => i !== index))
  }

  function toggleFocusArea(area: string) {
    setFocusAreas(prev =>
      prev.includes(area) ? prev.filter(a => a !== area) : [...prev, area]
    )
  }

  function toggleSource(key: keyof typeof sources) {
    setSources(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const isValid =
    (mode === 'open' && sectors.length > 0) ||
    (mode === 'competitive' && competitors.some(c => c.name.trim())) ||
    (mode === 'feature' && projectId.length > 0)

  const projectOptions = [
    { value: '', label: 'Select a project...' },
    ...projects.map(p => ({ value: p.id, label: p.name })),
  ]

  return (
    <Modal open={open} onClose={onClose} title="Run Discovery Scan" size="md">
      <div className="space-y-5 p-1 overflow-y-auto max-h-[70vh]">
        {/* Mode selector */}
        <div>
          <label className="text-xs font-medium text-text-secondary mb-2 block">Scan Mode</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {MODES.map(m => {
              const Icon = m.icon
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border px-3 py-3 min-h-[44px] text-xs transition-colors',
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
          <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
            {DEPTHS.map(d => (
              <label
                key={d.value}
                className={cn(
                  'flex items-center justify-center gap-2 rounded-lg border px-4 py-2 min-h-[44px] text-xs cursor-pointer transition-colors',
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

        {/* ── Open Mode Config ── */}
        {mode === 'open' && (
          <div className="space-y-3">
            <TagInput
              label="Sectors"
              tags={sectors}
              onChange={setSectors}
              placeholder="e.g. developer tools, AI productivity, fintech"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Geographic Focus (optional)"
                value={geoFocus}
                onChange={e => setGeoFocus(e.target.value)}
                placeholder="e.g. North America, EU"
              />
              <Input
                label="User Type (optional)"
                value={userType}
                onChange={e => setUserType(e.target.value)}
                placeholder="e.g. SMBs, enterprise, developers"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary mb-2 block">Sources</label>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(['web', 'reddit', 'hn', 'producthunt'] as const).map(key => (
                  <div key={key} className="flex items-center gap-2">
                    <ToggleSwitch
                      enabled={sources[key]}
                      onToggle={() => toggleSource(key)}
                      label={key}
                    />
                    <span className="text-xs text-text-secondary capitalize">
                      {key === 'hn' ? 'Hacker News' : key === 'producthunt' ? 'Product Hunt' : key}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Competitive Mode Config ── */}
        {mode === 'competitive' && (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-text-secondary mb-2 block">Competitors</label>
              <div className="space-y-2">
                {competitors.map((comp, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <Input
                      value={comp.name}
                      onChange={e => updateCompetitor(i, 'name', e.target.value)}
                      placeholder="Competitor name"
                      className="flex-1"
                    />
                    <Input
                      value={comp.website}
                      onChange={e => updateCompetitor(i, 'website', e.target.value)}
                      placeholder="Website URL (optional)"
                      className="flex-1"
                    />
                    {competitors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeCompetitor(i)}
                        className="mt-1 text-text-tertiary hover:text-accent-red text-xs px-2 py-1.5 min-h-[44px] sm:min-h-0"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={addCompetitorRow}
                  className="text-xs text-accent-cyan hover:text-accent-cyan/80 transition-colors"
                >
                  + Add competitor
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary mb-2 block">Analyse</label>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <Checkbox label="Pricing" checked={analysePricing} onChange={setAnalysePricing} />
                <Checkbox label="Features" checked={analyseFeatures} onChange={setAnalyseFeatures} />
                <Checkbox label="Reviews" checked={analyseReviews} onChange={setAnalyseReviews} />
              </div>
            </div>
          </div>
        )}

        {/* ── Feature Mode Config ── */}
        {mode === 'feature' && (
          <div className="space-y-3">
            <Select
              label="Project"
              value={projectId}
              onChange={setProjectId}
              options={projectOptions}
              placeholder="Select a project..."
            />
            <div>
              <label className="text-xs font-medium text-text-secondary mb-2 block">Focus Areas</label>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {FOCUS_AREAS.map(area => (
                  <Checkbox
                    key={area.value}
                    label={area.label}
                    checked={focusAreas.includes(area.value)}
                    onChange={() => toggleFocusArea(area.value)}
                  />
                ))}
              </div>
            </div>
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
            className="w-full md:w-auto"
          >
            {isSubmitting ? 'Starting...' : 'Run Scan'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
