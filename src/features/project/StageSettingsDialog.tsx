/**
 * StageSettingsDialog — 3-tab project settings.
 * Tab 1: Engine & Model (per-stage engine/model overrides)
 * Tab 2: Approvals & Gates (approval mode, QA routing, wireframe mode)
 * Tab 3: Execution (timeout, auto-retry)
 *
 * Mobile-first: stacked cards on small screens, tables on desktop.
 */
import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Modal, Button } from '@/components/ui'
import {
  getStageSettings, updateStageSettings, getQaBugRouting, setQaBugRouting,
  getBuildEngine, setBuildEngine, getEngineModels,
  getExecutionSettings, updateExecutionSettings,
} from '@/services/ProjectService'
import type { StageSettingsMap, BuildEngine, EngineModelsMap, ExecutionSettings } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { Loader2, Check, Shield, Zap, Bug, Palette, Timer, RotateCcw, Github, MessageSquare, ClipboardCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { renderModelOptions, getModelsForEngine, resolveAutoHint } from '@/utils/modelOptions'
import { GitHubDocsTab } from '@/features/project/settings/GitHubDocsTab'
import { ProjectDexSettings } from '@/features/dex/settings/ProjectDexSettings'
import { BrainCircuit } from 'lucide-react'

const SETTABLE_STAGES = [
  { key: 'spec', emoji: '📐', label: 'Spec' },
  { key: 'design', emoji: '🎨', label: 'Design' },
  { key: 'build', emoji: '🔨', label: 'Build' },
  { key: 'test', emoji: '🧪', label: 'Test' },
  { key: 'launch', emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow', emoji: '📈', label: 'Grow' },
]

const ENGINE_OPTIONS: { value: BuildEngine; label: string; icon: string; desc: string }[] = [
  { value: 'openclaw', label: 'OpenClaw', icon: '🤖', desc: 'Runs via OC gateway agent. Uses your Claude subscription.' },
  { value: 'claude-code', label: 'Claude Code', icon: '⚡', desc: 'Runs via CLI. Stream-json transcripts, session resume on validation failure.' },
  { value: 'cursor', label: 'Cursor', icon: '⚡', desc: 'Runs via CLI. No streaming transcripts. Uses your Cursor plan.' },
  { value: 'auto', label: 'Auto', icon: '🔄', desc: 'spec/design/QA/ops → OpenClaw, build → Claude Code.' },
]

const TABS = [
  { key: 'engine', label: 'Engine & Model', icon: Zap },
  { key: 'approvals', label: 'Approvals', icon: Shield },
  { key: 'execution', label: 'Execution', icon: Timer },
  { key: 'github', label: 'GitHub & Docs', icon: Github },
  { key: 'dex', label: 'Dex', icon: BrainCircuit },
] as const

type TabKey = typeof TABS[number]['key']

const TIMEOUT_PRESETS: { label: string; minutes: number }[] = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
  { label: '8h', minutes: 480 },
]


export function StageSettingsDialog({ open, onClose, projectId }: {
  open: boolean; onClose: () => void; projectId: string
}) {
  const { isConnected } = useGatewayStatus()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<TabKey>('engine')
  const [localSettings, setLocalSettings] = useState<StageSettingsMap>({})
  const [qaBugRouting, setQaBugRouting_] = useState<'pause' | 'auto'>('pause')
  const [wireframeMode, setWireframeMode_] = useState<'off' | 'manual' | 'auto'>('manual')
  const [buildEngine, setBuildEngine_] = useState<BuildEngine>('openclaw')
  const [defaultModel, setDefaultModel_] = useState<string | null>(null)
  const [chatModel, setChatModel_] = useState<string | null>(null)
  const [reviewModel, setReviewModel_] = useState<string | null>(null)
  const [chatEngine, setChatEngine_] = useState<string>('claude-code')
  const [reviewEngine, setReviewEngine_] = useState<string>('claude-code')
  const [execSettings, setExecSettings] = useState<ExecutionSettings>({
    timeout_enabled: false, timeout_minutes: 15,
    auto_retry_enabled: false, auto_retry_max: 2,
  })
  const [saved, setSaved] = useState(false)

  // ── Queries ────────────────────────────────────────────────────────────
  const settingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    enabled: open && !!projectId, staleTime: 5_000,
  })
  const qaRoutingQuery = useQuery({
    queryKey: ['qa-routing', projectId],
    queryFn: () => getQaBugRouting(projectId),
    enabled: open && !!projectId, staleTime: 10_000,
  })
  const engineQuery = useQuery({
    queryKey: ['build-engine', projectId],
    queryFn: () => getBuildEngine(projectId),
    enabled: open && !!projectId, staleTime: 10_000,
  })
  const execQuery = useQuery({
    queryKey: ['execution-settings', projectId],
    queryFn: () => getExecutionSettings(projectId),
    enabled: open && !!projectId, staleTime: 10_000,
  })
  const gatewayModelsQuery = useQuery({
    queryKey: ['models'], queryFn: listModels,
    enabled: open && isConnected, staleTime: 60_000,
  })
  const engineModelsQuery = useQuery({
    queryKey: ['engine-models'], queryFn: getEngineModels,
    enabled: open, staleTime: 60_000,
  })
  // Chat model preference for Project Chat sessions
  const chatModelQuery = useQuery<{ chat_model: string | null; default_model: string | null }>({
    queryKey: ['chat-model', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/project-chat/${projectId}/chat-model`)
      if (!res.ok) return { chat_model: null, default_model: null }
      return res.json()
    },
    enabled: open && !!projectId, staleTime: 10_000,
  })

  const gatewayModels = useMemo(() =>
    (gatewayModelsQuery.data?.models ?? []).map(m => ({ id: m.id, label: m.name ?? m.id })),
    [gatewayModelsQuery.data]
  )
  const engineModelsMap: EngineModelsMap = engineModelsQuery.data ?? {}

  // ── Sync state ─────────────────────────────────────────────────────────
  useEffect(() => { if (settingsQuery.data) setLocalSettings(settingsQuery.data) }, [settingsQuery.data])
  useEffect(() => { if (qaRoutingQuery.data) setQaBugRouting_(qaRoutingQuery.data) }, [qaRoutingQuery.data])
  useEffect(() => {
    if (engineQuery.data) {
      setBuildEngine_(engineQuery.data.engine)
      setDefaultModel_(engineQuery.data.default_model)
    }
  }, [engineQuery.data])
  useEffect(() => { if (execQuery.data) setExecSettings(execQuery.data) }, [execQuery.data])
  useEffect(() => {
    if (settingsQuery.data?.design?.wireframe_mode)
      setWireframeMode_(settingsQuery.data.design.wireframe_mode as 'off' | 'manual' | 'auto')
  }, [settingsQuery.data])
  useEffect(() => { if (chatModelQuery.data !== undefined) setChatModel_(chatModelQuery.data?.chat_model ?? null) }, [chatModelQuery.data])

  const reviewModelQuery = useQuery<{ review_model: string | null }>({
    queryKey: ['review-model', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/project-chat/${projectId}/review-model`)
      if (!res.ok) return { review_model: null }
      return res.json()
    },
    enabled: open && !!projectId, staleTime: 10_000,
  })
  useEffect(() => { if (reviewModelQuery.data !== undefined) setReviewModel_(reviewModelQuery.data?.review_model ?? null) }, [reviewModelQuery.data])

  // Engine queries
  const chatEngineQuery = useQuery<{ chat_engine: string }>({
    queryKey: ['chat-engine', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/project-chat/${projectId}/chat-engine`)
      if (!res.ok) return { chat_engine: 'claude-code' }
      return res.json()
    },
    enabled: open && !!projectId, staleTime: 10_000,
  })
  const reviewEngineQuery = useQuery<{ review_engine: string }>({
    queryKey: ['review-engine', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/project-chat/${projectId}/review-engine`)
      if (!res.ok) return { review_engine: 'claude-code' }
      return res.json()
    },
    enabled: open && !!projectId, staleTime: 10_000,
  })
  useEffect(() => { if (chatEngineQuery.data) setChatEngine_(chatEngineQuery.data.chat_engine || 'claude-code') }, [chatEngineQuery.data])
  useEffect(() => { if (reviewEngineQuery.data) setReviewEngine_(reviewEngineQuery.data.review_engine || 'claude-code') }, [reviewEngineQuery.data])

  useEffect(() => { if (open) setSaved(false) }, [open])

  // ── Mutations ──────────────────────────────────────────────────────────
  const qaRoutingMutation = useMutation({
    mutationFn: (routing: 'pause' | 'auto') => setQaBugRouting(projectId, routing),
    onSuccess: (_d, routing) => { setQaBugRouting_(routing); queryClient.invalidateQueries({ queryKey: ['qa-routing', projectId] }) },
  })
  const engineMutation = useMutation({
    mutationFn: (engine: BuildEngine) => setBuildEngine(projectId, { engine, default_model: null }),
    onSuccess: (data) => {
      setBuildEngine_(data.engine)
      setDefaultModel_(data.default_model)
      queryClient.invalidateQueries({ queryKey: ['build-engine', projectId] })
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] })
    },
  })
  // Persist project default model immediately on change
  const modelMutation = useMutation({
    mutationFn: (model: string | null) => setBuildEngine(projectId, { default_model: model }),
    onSuccess: (data) => {
      setDefaultModel_(data.default_model)
      queryClient.invalidateQueries({ queryKey: ['build-engine', projectId] })
    },
  })
  // Persist chat model preference immediately on change
  const chatModelMutation = useMutation({
    mutationFn: async (model: string | null) => {
      await fetch(`/api/project-chat/${projectId}/chat-model`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_model: model }),
      })
      return model
    },
    onSuccess: (model) => {
      setChatModel_(model)
      queryClient.invalidateQueries({ queryKey: ['chat-model', projectId] })
    },
  })
  const reviewModelMutation = useMutation({
    mutationFn: async (model: string | null) => {
      await fetch(`/api/project-chat/${projectId}/review-model`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ review_model: model }),
      })
      return model
    },
    onSuccess: (model) => {
      setReviewModel_(model)
      queryClient.invalidateQueries({ queryKey: ['review-model', projectId] })
    },
  })
  const chatEngineMutation = useMutation({
    mutationFn: async (engine: string) => {
      await fetch(`/api/project-chat/${projectId}/chat-engine`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_engine: engine }),
      })
      return engine
    },
    onSuccess: (engine) => {
      setChatEngine_(engine)
      queryClient.invalidateQueries({ queryKey: ['chat-engine', projectId] })
    },
  })
  const reviewEngineMutation = useMutation({
    mutationFn: async (engine: string) => {
      await fetch(`/api/project-chat/${projectId}/review-engine`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ review_engine: engine }),
      })
      return engine
    },
    onSuccess: (engine) => {
      setReviewEngine_(engine)
      queryClient.invalidateQueries({ queryKey: ['review-engine', projectId] })
    },
  })
  const saveMutation = useMutation({
    mutationFn: () => updateStageSettings(projectId, localSettings),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
      setLocalSettings(data); setSaved(true); setTimeout(() => setSaved(false), 2500)
    },
  })
  const execMutation = useMutation({
    mutationFn: (s: Partial<ExecutionSettings>) => updateExecutionSettings(projectId, s),
    onSuccess: (data) => {
      setExecSettings(data)
      queryClient.invalidateQueries({ queryKey: ['execution-settings', projectId] })
      setSaved(true); setTimeout(() => setSaved(false), 2500)
    },
  })

  // ── Handlers ───────────────────────────────────────────────────────────
  const handleEngineChange = (engine: BuildEngine) => {
    setBuildEngine_(engine)
    setDefaultModel_(null)
    engineMutation.mutate(engine)
    // Clear model overrides when engine changes (models may be incompatible)
    setLocalSettings(prev => {
      const next = { ...prev }
      for (const s of SETTABLE_STAGES) {
        if (next[s.key]?.model_override) next[s.key] = { ...next[s.key], model_override: null }
      }
      return next
    })
    setSaved(false)
  }

  const handleStageEngineChange = (stage: string, engine: string) => {
    setLocalSettings(prev => ({
      ...prev,
      [stage]: {
        ...prev[stage],
        engine_override: engine || null,
        model_engine_override: null, // reset model when engine changes
      }
    }))
    setSaved(false)
  }

  const handleStageModelChange = (stage: string, model: string) => {
    const stageEngine = localSettings[stage]?.engine_override
    if (stageEngine) {
      // Model paired with stage engine override
      setLocalSettings(prev => ({ ...prev, [stage]: { ...prev[stage], model_engine_override: model || null } }))
    } else {
      // Model for project default engine
      setLocalSettings(prev => ({ ...prev, [stage]: { ...prev[stage], model_override: model || null } }))
    }
    setSaved(false)
  }

  const handleApprovalChange = (stage: string, mode: 'manual' | 'auto' | 'force_manual') => {
    setLocalSettings(prev => ({ ...prev, [stage]: { ...prev[stage], approval_mode: mode } }))
    setSaved(false)
  }

  const handleSetAllApproval = (mode: 'manual' | 'auto') => {
    setLocalSettings(prev => {
      const next = { ...prev }
      for (const s of SETTABLE_STAGES) next[s.key] = { ...next[s.key], approval_mode: mode }
      return next
    })
    setSaved(false)
  }

  // ── Derived ────────────────────────────────────────────────────────────
  const isLoading = settingsQuery.isLoading || gatewayModelsQuery.isLoading
  const autoCount = SETTABLE_STAGES.filter(s => localSettings[s.key]?.approval_mode === 'auto').length
  const engineOverrideCount = SETTABLE_STAGES.filter(s => localSettings[s.key]?.engine_override).length
  const modelOverrideCount = SETTABLE_STAGES.filter(s => localSettings[s.key]?.model_override || localSettings[s.key]?.model_engine_override).length
  const engineOption = ENGINE_OPTIONS.find(e => e.value === buildEngine) || ENGINE_OPTIONS[0]

  return (
    <Modal open={open} onClose={onClose} title="Project Settings" className="max-w-3xl max-h-[90dvh] flex flex-col">
      {/* Tab bar */}
      <div className="flex gap-1 border-b border-border mb-3 -mx-4 px-4">
        {TABS.map(tab => {
          const Icon = tab.icon
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-all -mb-px',
                activeTab === tab.key
                  ? 'border-accent-cyan text-accent-cyan'
                  : 'border-transparent text-text-tertiary hover:text-text-secondary'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.label.split(' ')[0]}</span>
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto -mx-4 px-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-xl">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : (
          <>
            {/* ── Tab 1: Engine & Model ── */}
            {activeTab === 'engine' && (
              <div className="space-y-3">
                {/* Project default engine */}
                <div className="rounded-lg border border-accent-yellow/20 bg-accent-yellow/5 p-2.5 sm:p-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-accent-yellow" />
                    <span className="text-xs font-semibold text-text-primary">Project Default Engine</span>
                  </div>
                  <div className="grid grid-cols-2 sm:flex gap-1.5">
                    {ENGINE_OPTIONS.map(opt => (
                      <button key={opt.value} type="button" onClick={() => handleEngineChange(opt.value)}
                        disabled={engineMutation.isPending}
                        className={cn(
                          'px-2.5 py-1.5 rounded-md text-xs font-medium border transition-all text-center',
                          buildEngine === opt.value
                            ? 'border-accent-yellow/50 bg-accent-yellow/15 text-accent-yellow shadow-[0_0_8px_rgba(234,179,8,0.15)]'
                            : 'border-border bg-bg-tertiary text-text-secondary hover:text-text-primary hover:border-border/80'
                        )}>
                        {opt.icon} {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-text-tertiary leading-relaxed">{engineOption.desc}</p>
                  {/* Project default model dropdown — persisted immediately */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-1">
                    <span className="text-[10px] text-text-tertiary shrink-0">Default model:</span>
                    <select
                      value={defaultModel || ''}
                      onChange={e => {
                        const model = e.target.value || null
                        setDefaultModel_(model)
                        modelMutation.mutate(model)
                      }}
                      disabled={modelMutation.isPending}
                      className="flex-1 min-h-[44px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
                    >
                      <option value="">
                        {buildEngine === 'claude-code' ? 'Subscription default' :
                         buildEngine === 'cursor' ? 'Engine default' :
                         'Gateway default'}
                      </option>
                      {renderModelOptions(getModelsForEngine(null, buildEngine, gatewayModels, engineModelsMap))}
                    </select>
                  </div>
                </div>

                {/* Chat Engine + Model — for Project Chat sessions */}
                <div className="rounded-lg border border-accent-cyan/20 bg-accent-cyan/5 p-2.5 sm:p-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-accent-cyan" />
                    <span className="text-xs font-semibold text-text-primary">Project Chat</span>
                  </div>
                  <p className="text-[10px] text-text-tertiary leading-relaxed">
                    Engine and model for Project Chat sessions. CLI engines have full file access.
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-[10px] text-text-tertiary shrink-0">Engine:</span>
                    <select
                      value={chatEngine || 'claude-code'}
                      onChange={e => {
                        const eng = e.target.value
                        setChatEngine_(eng)
                        chatEngineMutation.mutate(eng)
                        setChatModel_(null)
                        chatModelMutation.mutate(null)
                      }}
                      className="flex-1 min-h-[44px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
                    >
                      <option value="claude-code">Claude Code</option>
                      <option value="codex">Codex CLI</option>
                      <option value="cursor">Cursor CLI</option>
                    </select>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-[10px] text-text-tertiary shrink-0">Model:</span>
                    <select
                      value={chatModel || ''}
                      onChange={e => {
                        const model = e.target.value || null
                        setChatModel_(model)
                        chatModelMutation.mutate(model)
                      }}
                      disabled={chatModelMutation.isPending}
                      className="flex-1 min-h-[44px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
                    >
                      <option value="">Engine default</option>
                      {renderModelOptions(getModelsForEngine(chatEngine as BuildEngine, chatEngine as BuildEngine, gatewayModels, engineModelsMap))}
                    </select>
                  </div>
                </div>

                {/* Review Engine + Model — for Review sessions */}
                <div className="rounded-lg border border-accent-amber/20 bg-accent-amber/5 p-2.5 sm:p-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5 text-accent-amber" />
                    <span className="text-xs font-semibold text-text-primary">Project Review</span>
                  </div>
                  <p className="text-[10px] text-text-tertiary leading-relaxed">
                    Engine and model for Project Review and Task Review chat sessions.
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-[10px] text-text-tertiary shrink-0">Engine:</span>
                    <select
                      value={reviewEngine || 'claude-code'}
                      onChange={e => {
                        const eng = e.target.value
                        setReviewEngine_(eng)
                        reviewEngineMutation.mutate(eng)
                        setReviewModel_(null)
                        reviewModelMutation.mutate(null)
                      }}
                      className="flex-1 min-h-[44px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-amber/30"
                    >
                      <option value="claude-code">Claude Code</option>
                      <option value="codex">Codex CLI</option>
                      <option value="cursor">Cursor CLI</option>
                    </select>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-[10px] text-text-tertiary shrink-0">Model:</span>
                    <select
                      value={reviewModel || ''}
                      onChange={e => {
                        const model = e.target.value || null
                        setReviewModel_(model)
                        reviewModelMutation.mutate(model)
                      }}
                      disabled={reviewModelMutation.isPending}
                      className="flex-1 min-h-[44px] text-xs bg-bg-primary border border-border rounded-md px-2 py-1 text-text-tertiary cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-amber/30"
                    >
                      <option value="">Engine default</option>
                      {renderModelOptions(getModelsForEngine(reviewEngine as BuildEngine, reviewEngine as BuildEngine, gatewayModels, engineModelsMap))}
                    </select>
                  </div>
                </div>

                {/* Priority chain note */}
                <div className="text-[10px] text-text-tertiary bg-bg-primary/50 border border-border-subtle rounded-md px-2.5 py-1.5">
                  <strong>Priority:</strong> Task override → Stage override → Project default
                </div>

                {/* Per-stage engine + model table */}
                <div className="space-y-1">
                  <div className="hidden md:flex items-center gap-md px-sm text-[10px] uppercase tracking-wider text-text-tertiary font-medium">
                    <div className="w-20 shrink-0">Stage</div>
                    <div className="w-[140px] shrink-0">Engine</div>
                    <div className="flex-1">Model</div>
                  </div>
                  {SETTABLE_STAGES.map((stage, i) => {
                    const setting = localSettings[stage.key] ?? {}
                    const stageEngine = setting.engine_override || null
                    const hasEngineOverride = !!stageEngine
                    const stageModels = getModelsForEngine(stageEngine as BuildEngine | null, buildEngine, gatewayModels, engineModelsMap)
                    const modelValue = stageEngine ? (setting.model_engine_override || '') : (setting.model_override || '')
                    const hasModelOverride = !!modelValue
                    const autoHint = resolveAutoHint(stageEngine as BuildEngine || buildEngine, stage.key)

                    return (
                      <motion.div key={stage.key}
                        initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}
                        className={cn(
                          'rounded-lg border p-2 sm:p-2.5 transition-all',
                          hasEngineOverride || hasModelOverride ? 'border-accent-purple/30 bg-accent-purple/5' : 'border-border/50'
                        )}>
                        {/* Mobile layout */}
                        <div className="md:hidden space-y-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-base leading-none">{stage.emoji}</span>
                            <span className="text-sm font-medium text-text-primary">{stage.label}</span>
                            {autoHint && <span className="text-[9px] text-text-quaternary ml-auto">{autoHint}</span>}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <select value={stageEngine || ''} onChange={e => handleStageEngineChange(stage.key, e.target.value)}
                              className={cn('min-h-[44px] text-[11px] rounded-md px-2 py-1.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                                hasEngineOverride ? 'bg-accent-purple/10 border border-accent-purple/30 text-accent-purple' : 'bg-bg-primary border border-border text-text-tertiary'
                              )}>
                              <option value="">Default</option>
                              {ENGINE_OPTIONS.map(e => <option key={e.value} value={e.value}>{e.icon} {e.label}</option>)}
                            </select>
                            <select value={modelValue} onChange={e => handleStageModelChange(stage.key, e.target.value)}
                              className={cn('min-h-[44px] text-[11px] rounded-md px-2 py-1.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                                hasModelOverride ? 'bg-accent-purple/10 border border-accent-purple/30 text-accent-purple' : 'bg-bg-primary border border-border text-text-tertiary'
                              )}>
                              <option value="">{stageEngine === 'claude-code' ? 'Sub default' : stageEngine === 'cursor' ? 'Engine default' : 'Default'}</option>
                              {renderModelOptions(stageModels)}
                            </select>
                          </div>
                        </div>

                        {/* Desktop layout */}
                        <div className="hidden md:flex items-center gap-md">
                          <div className="w-20 flex items-center gap-1.5 shrink-0">
                            <span className="text-base leading-none">{stage.emoji}</span>
                            <span className="text-sm font-medium text-text-primary">{stage.label}</span>
                          </div>
                          <div className="w-[140px] shrink-0">
                            <select value={stageEngine || ''} onChange={e => handleStageEngineChange(stage.key, e.target.value)}
                              className={cn('w-full min-h-[44px] text-xs rounded-md px-sm py-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                                hasEngineOverride ? 'bg-accent-purple/5 border border-accent-purple/30 text-accent-purple' : 'bg-bg-primary border border-border text-text-tertiary'
                              )}>
                              <option value="">Default{autoHint ? ` (${autoHint})` : ''}</option>
                              {ENGINE_OPTIONS.map(e => <option key={e.value} value={e.value}>{e.icon} {e.label}</option>)}
                            </select>
                          </div>
                          <div className="flex-1 min-w-0">
                            <select value={modelValue} onChange={e => handleStageModelChange(stage.key, e.target.value)}
                              className={cn('w-full min-h-[44px] text-xs rounded-md px-sm py-xs cursor-pointer min-w-[140px] focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                                hasModelOverride ? 'bg-accent-purple/5 border border-accent-purple/30 text-accent-purple' : 'bg-bg-primary border border-border text-text-tertiary'
                              )}>
                              <option value="">{stageEngine === 'claude-code' ? 'Subscription default' : stageEngine === 'cursor' ? 'Engine default' : 'Department default'}</option>
                              {renderModelOptions(stageModels)}
                            </select>
                          </div>
                        </div>
                      </motion.div>
                    )
                  })}
                </div>

                {/* Summary chips */}
                <div className="flex flex-wrap gap-2 text-[10px] text-text-tertiary">
                  {engineOverrideCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-accent-purple/10 text-accent-purple">
                      {engineOverrideCount} engine override{engineOverrideCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {modelOverrideCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-accent-purple/10 text-accent-purple">
                      {modelOverrideCount} model override{modelOverrideCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* ── Tab 2: Approvals & Gates ── */}
            {activeTab === 'approvals' && (
              <div className="space-y-3">
                {/* Bulk buttons */}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Bulk:</span>
                  <button type="button" onClick={() => handleSetAllApproval('manual')}
                    className={cn('text-[11px] px-2.5 py-1 rounded-md border font-medium transition-all',
                      autoCount === 0 ? 'border-accent-amber/40 bg-accent-amber/10 text-accent-amber' : 'border-border text-text-tertiary hover:text-text-secondary'
                    )}>All Manual</button>
                  <button type="button" onClick={() => handleSetAllApproval('auto')}
                    className={cn('text-[11px] px-2.5 py-1 rounded-md border font-medium transition-all',
                      autoCount === SETTABLE_STAGES.length ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan' : 'border-border text-text-tertiary hover:text-text-secondary'
                    )}>All Auto</button>
                </div>

                {/* Per-stage approval mode */}
                <div className="space-y-1">
                  {SETTABLE_STAGES.map((stage, i) => {
                    const setting = localSettings[stage.key] ?? {}
                    const mode = (setting.approval_mode ?? 'manual') as 'auto' | 'manual' | 'force_manual'
                    const showBugRouting = stage.key === 'test'
                    const showWireframe = stage.key === 'design'
                    // Three-state cycle (Gloworm bug 14 fix): auto → manual
                    // → force_manual → auto. `manual` can be overridden by
                    // a danger-zone allowlist grant; `force_manual` cannot.
                    const nextMode: Record<typeof mode, typeof mode> = {
                      auto: 'manual',
                      manual: 'force_manual',
                      force_manual: 'auto',
                    }
                    const modeLabel = mode === 'auto' ? '⚡ Auto'
                      : mode === 'manual' ? '👁 Manual (overridable)'
                      : '🔒 Force manual'
                    const modeClass = mode === 'auto'
                      ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan'
                      : mode === 'manual'
                        ? 'border-accent-amber/30 bg-accent-amber/5 text-accent-amber'
                        : 'border-accent-red/40 bg-accent-red/10 text-accent-red'
                    const modeHint = mode === 'auto'
                      ? 'Deliverables auto-approve on validation pass. Pipeline continues.'
                      : mode === 'manual'
                        ? 'CEO reviews by default. Allowlisting approve_deliverable/approve_gate lets Dex auto-approve.'
                        : 'CEO must approve — Dex cannot auto-advance even when allowlisted.'

                    return (
                      <motion.div key={stage.key}
                        initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}
                        className={cn('rounded-lg border p-2.5 transition-all',
                          mode === 'auto' ? 'border-accent-cyan/20 bg-accent-cyan/5' : 'border-border/50'
                        )}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="text-base leading-none">{stage.emoji}</span>
                            <span className="text-sm font-medium text-text-primary">{stage.label}</span>
                          </div>
                          <button type="button" onClick={() => handleApprovalChange(stage.key, nextMode[mode])}
                            className={cn('px-2.5 py-1 rounded-md border text-[11px] font-medium transition-all', modeClass)}>
                            {modeLabel}
                          </button>
                        </div>
                        <p className="text-[10px] text-text-tertiary mt-1">{modeHint}</p>

                        {/* Stage-specific controls */}
                        {(showBugRouting || showWireframe) && (
                          <div className="flex gap-2 mt-2">
                            {showBugRouting && (
                              <button type="button" onClick={() => {
                                const next = qaBugRouting === 'auto' ? 'pause' : 'auto'
                                setQaBugRouting_(next); qaRoutingMutation.mutate(next)
                              }}
                                className={cn('flex-1 py-1.5 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1',
                                  qaBugRouting === 'auto' ? 'border-accent-green/40 bg-accent-green/10 text-accent-green' : 'border-accent-purple/30 bg-accent-purple/5 text-accent-purple'
                                )}>
                                <Bug className="w-3 h-3" />{qaBugRouting === 'auto' ? 'Auto-fix bugs' : 'CEO reviews bugs'}
                              </button>
                            )}
                            {showWireframe && (
                              <button type="button" onClick={() => {
                                const cycle = { off: 'manual' as const, manual: 'auto' as const, auto: 'off' as const }
                                const next = cycle[wireframeMode]; setWireframeMode_(next)
                                setLocalSettings(prev => {
                                  const updated = { ...prev, design: { ...prev.design, wireframe_mode: next } }
                                  updateStageSettings(projectId, updated).then(data => {
                                    queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] }); setLocalSettings(data)
                                  })
                                  return updated
                                })
                              }}
                                className={cn('flex-1 py-1.5 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1',
                                  wireframeMode === 'auto' ? 'border-accent-green/40 bg-accent-green/10 text-accent-green'
                                    : wireframeMode === 'manual' ? 'border-accent-purple/30 bg-accent-purple/5 text-accent-purple'
                                    : 'border-border bg-bg-tertiary/50 text-text-tertiary'
                                )}>
                                <Palette className="w-3 h-3" />
                                {wireframeMode === 'auto' ? '⚡ Auto wireframe' : wireframeMode === 'manual' ? '👁 Review wireframe' : '⏭ Wireframe off'}
                              </button>
                            )}
                          </div>
                        )}
                      </motion.div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── Tab 3: Execution ── */}
            {activeTab === 'execution' && (
              <div className="space-y-4">
                {/* Task Timeout */}
                <div className="rounded-lg border border-border p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Timer className="w-4 h-4 text-accent-amber" />
                      <span className="text-sm font-semibold text-text-primary">Task Timeout (hard limit)</span>
                    </div>
                    <button type="button" onClick={() => {
                      const next = { ...execSettings, timeout_enabled: !execSettings.timeout_enabled }
                      setExecSettings(next); execMutation.mutate(next)
                    }}
                      className={cn('w-10 h-5 rounded-full transition-colors relative',
                        execSettings.timeout_enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border'
                      )}>
                      <span className={cn('absolute w-4 h-4 rounded-full bg-white top-0.5 transition-all shadow-sm',
                        execSettings.timeout_enabled ? 'left-[22px]' : 'left-0.5'
                      )} />
                    </button>
                  </div>
                  <p className="text-[11px] text-text-tertiary">
                    Task is aborted after this many minutes, even if the agent is still generating. Raise this for slow local models on long-running or overnight work. When off, no hard cap is applied.
                  </p>
                  {execSettings.timeout_enabled && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-text-secondary">Timeout after</span>
                        <input type="number" min={5} max={480} value={execSettings.timeout_minutes}
                          onChange={e => {
                            const v = Math.max(5, Math.min(480, parseInt(e.target.value) || 30))
                            setExecSettings(prev => ({ ...prev, timeout_minutes: v }))
                          }}
                          onBlur={() => execMutation.mutate(execSettings)}
                          className="w-20 min-h-[44px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
                        />
                        <span className="text-xs text-text-secondary">minutes</span>
                        <span className="text-[10px] text-text-quaternary">(min 5, max 480)</span>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {TIMEOUT_PRESETS.map(preset => {
                          const active = execSettings.timeout_minutes === preset.minutes
                          return (
                            <button key={preset.minutes} type="button"
                              onClick={() => {
                                const next = { ...execSettings, timeout_minutes: preset.minutes }
                                setExecSettings(next); execMutation.mutate(next)
                              }}
                              className={cn('text-[11px] px-2 py-1 rounded-md border transition-colors min-h-[28px]',
                                active
                                  ? 'bg-accent-cyan/10 border-accent-cyan text-accent-cyan'
                                  : 'bg-bg-tertiary border-border text-text-secondary hover:border-accent-cyan/40 hover:text-text-primary'
                              )}>
                              {preset.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Auto-Retry */}
                <div className="rounded-lg border border-border p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <RotateCcw className="w-4 h-4 text-accent-purple" />
                      <span className="text-sm font-semibold text-text-primary">Auto-Retry</span>
                    </div>
                    <button type="button" onClick={() => {
                      const next = { ...execSettings, auto_retry_enabled: !execSettings.auto_retry_enabled }
                      setExecSettings(next); execMutation.mutate(next)
                    }}
                      className={cn('w-10 h-5 rounded-full transition-colors relative',
                        execSettings.auto_retry_enabled ? 'bg-accent-cyan' : 'bg-bg-tertiary border border-border'
                      )}>
                      <span className={cn('absolute w-4 h-4 rounded-full bg-white top-0.5 transition-all shadow-sm',
                        execSettings.auto_retry_enabled ? 'left-[22px]' : 'left-0.5'
                      )} />
                    </button>
                  </div>
                  <p className="text-[11px] text-text-tertiary">
                    When a task is blocked (timeout, validation failure, CLI error), automatically reset and re-run.
                    Each retry is a full fresh cycle (includes resume if using Claude Code).
                  </p>
                  {execSettings.auto_retry_enabled && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-text-secondary">Max retries</span>
                      <input type="number" min={1} max={5} value={execSettings.auto_retry_max}
                        onChange={e => {
                          const v = Math.max(1, Math.min(5, parseInt(e.target.value) || 2))
                          setExecSettings(prev => ({ ...prev, auto_retry_max: v }))
                        }}
                        onBlur={() => execMutation.mutate(execSettings)}
                        className="w-14 min-h-[44px] text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1 text-text-primary text-center focus:outline-none focus:border-accent-cyan/50"
                      />
                      <span className="text-[10px] text-text-quaternary">(1–5)</span>
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="text-[10px] text-text-quaternary bg-bg-primary/50 border border-border-subtle rounded-md px-2.5 py-2">
                  Task cards always show elapsed time and last activity regardless of these settings.
                  Use the Stop button for immediate manual control.
                </div>
              </div>
            )}

            {/* ── Tab 4: GitHub & Docs ── */}
            {activeTab === 'github' && (
              <GitHubDocsTab projectId={projectId} />
            )}

            {/* ── Tab 5: Dex Autonomy ── */}
            {activeTab === 'dex' && (
              <ProjectDexSettings projectId={projectId} currentMode="manual" />
            )}
          </>
        )}
      </div>

      {/* Sticky footer */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-3 mt-3 border-t border-border shrink-0">
        <AnimatePresence mode="wait">
          {saved && (
            <motion.div initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }}
              className="flex items-center gap-xs text-accent-green text-xs font-medium">
              <Check className="w-3.5 h-3.5" />Saved
            </motion.div>
          )}
          {saveMutation.isError && (
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-accent-red text-xs">Failed to save</motion.span>
          )}
          {!saved && !saveMutation.isError && <div />}
        </AnimatePresence>
        <div className="flex flex-col sm:flex-row gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm"
            onClick={() => { saveMutation.mutate(); if (activeTab === 'execution') execMutation.mutate(execSettings) }}
            disabled={saveMutation.isPending || execMutation.isPending || isLoading}
            isLoading={saveMutation.isPending || execMutation.isPending}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  )
}
