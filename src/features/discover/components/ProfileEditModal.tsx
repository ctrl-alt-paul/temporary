/**
 * ProfileEditModal — modal for creating/editing scan profiles.
 */
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { TagInput } from '@/components/ui/TagInput'
import { Checkbox } from '@/components/ui/Checkbox'
import { ToggleSwitch } from '@/components/ui/ToggleSwitch'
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

const FOCUS_AREAS = [
  { value: 'ux', label: 'UX' },
  { value: 'monetisation', label: 'Monetisation' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'performance', label: 'Performance' },
  { value: 'mobile', label: 'Mobile' },
] as const

interface CompetitorRow {
  name: string
  website: string
}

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
    if (!open) return
    if (profile) {
      setName(profile.name)
      setMode(profile.mode)
      setDepth(profile.depth)
      setSchedule(profile.schedule ?? '')
      setBudget(String(profile.budget_cap_usd ?? 0.5))

      let cfg: Record<string, unknown> = {}
      try { cfg = typeof profile.config_json === 'string' ? JSON.parse(profile.config_json) : profile.config_json } catch { /* empty */ }

      setModel((cfg.model as string) ?? null)

      // Open
      setSectors(Array.isArray(cfg.sectors) ? (cfg.sectors as string[]) : [])
      setGeoFocus((cfg.geographic_focus as string) ?? '')
      setUserType((cfg.user_type as string) ?? '')
      const srcCfg = cfg.sources as Record<string, boolean> | undefined
      setSources({
        web: srcCfg?.web !== false,
        reddit: srcCfg?.reddit !== false,
        hn: srcCfg?.hn !== false,
        producthunt: srcCfg?.producthunt !== false,
      })

      // Competitive
      if (Array.isArray(cfg.competitors)) {
        const comps = (cfg.competitors as Array<string | { name: string; website?: string }>).map(c =>
          typeof c === 'string' ? { name: c, website: '' } : { name: c.name || '', website: c.website || '' }
        )
        setCompetitors(comps.length > 0 ? comps : [{ name: '', website: '' }])
      } else {
        setCompetitors([{ name: '', website: '' }])
      }
      setAnalysePricing((cfg.analyse_pricing as boolean) !== false)
      setAnalyseFeatures((cfg.analyse_features as boolean) !== false)
      setAnalyseReviews((cfg.analyse_reviews as boolean) !== false)

      // Feature
      setProjectId((cfg.project_id as string) ?? '')
      setFocusAreas(Array.isArray(cfg.focus_areas) ? (cfg.focus_areas as string[]) : [])
    } else {
      setName('')
      setMode('open')
      setDepth('quick')
      setSchedule('')
      setBudget('0.50')
      setModel(null)
      setSectors([])
      setGeoFocus('')
      setUserType('')
      setSources({ web: true, reddit: true, hn: true, producthunt: true })
      setCompetitors([{ name: '', website: '' }])
      setAnalysePricing(true)
      setAnalyseFeatures(true)
      setAnalyseReviews(true)
      setProjectId('')
      setFocusAreas([])
    }
  }, [open, profile])

  function handleSubmit() {
    if (!name.trim()) return
    let config: Record<string, unknown> = {}

    if (mode === 'open') {
      config = {
        sectors,
        geographic_focus: geoFocus || null,
        user_type: userType || null,
        sources,
      }
    } else if (mode === 'competitive') {
      const validComps = competitors.filter(c => c.name.trim())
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
      config = {
        project_id: projectId,
        focus_areas: focusAreas,
      }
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

  const projectOptions = [
    { value: '', label: 'Select a project...' },
    ...projects.map(p => ({ value: p.id, label: p.name })),
  ]

  return (
    <Modal open={open} onClose={onClose} title={profile ? 'Edit Profile' : 'New Profile'} size="md">
      <div className="space-y-4 p-1 overflow-y-auto max-h-[70vh]">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekly SaaS Scan" />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Mode" value={mode} onChange={(v) => setMode(v as ScanMode)} options={MODE_OPTIONS} />
          <Select label="Depth" value={depth} onChange={(v) => setDepth(v as ScanDepth)} options={DEPTH_OPTIONS} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Schedule" value={schedule} onChange={setSchedule} options={SCHEDULE_OPTIONS} />
          <Input label="Budget Cap ($/mo)" type="number" min={0} step={0.1} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </div>

        <ModelSelector label="Model" value={model} onChange={setModel} />

        {/* ── Open Mode Config ── */}
        {mode === 'open' && (
          <div className="space-y-3">
            <TagInput
              label="Sectors"
              tags={sectors}
              onChange={setSectors}
              placeholder="e.g. developer tools, AI productivity"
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
                placeholder="e.g. SMBs, developers"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-text-secondary mb-2 block">Sources</label>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(['web', 'reddit', 'hn', 'producthunt'] as const).map(key => (
                  <div key={key} className="flex items-center gap-2">
                    <ToggleSwitch enabled={sources[key]} onToggle={() => toggleSource(key)} label={key} />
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
            <Select label="Project" value={projectId} onChange={setProjectId} options={projectOptions} placeholder="Select a project..." />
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
