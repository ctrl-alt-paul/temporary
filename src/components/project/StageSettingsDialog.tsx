/**
 * StageSettingsDialog — per-project, per-stage model override and approval mode.
 * CEO-grade polish: glass panels, glow accents, token-based spacing/colors.
 */
import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'framer-motion'
import { Modal, Button } from '@/components/ui'
import { getStageSettings, updateStageSettings, getQaBugRouting, setQaBugRouting } from '@/services/ProjectService'
import type { StageSettingsMap } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { Loader2, Check, Sparkles, Shield, Bug, Palette } from 'lucide-react'
import { cn } from '@/lib/utils'

const SETTABLE_STAGES = [
  { key: 'spec', emoji: '📐', label: 'Spec' },
  { key: 'design', emoji: '🎨', label: 'Design' },
  { key: 'build', emoji: '🔨', label: 'Build' },
  { key: 'test', emoji: '🧪', label: 'Test' },
  { key: 'launch', emoji: '🚀', label: 'Launch' },
  { key: 'maintain', emoji: '🔧', label: 'Maintain' },
  { key: 'grow', emoji: '📈', label: 'Grow' },
]

interface StageSettingsDialogProps {
  open: boolean
  onClose: () => void
  projectId: string
}

export function StageSettingsDialog({ open, onClose, projectId }: StageSettingsDialogProps) {
  const { isConnected } = useGatewayStatus()
  const queryClient = useQueryClient()
  const [localSettings, setLocalSettings] = useState<StageSettingsMap>({})
  const [qaBugRouting, setQaBugRouting_] = useState<'pause' | 'auto'>('pause')
  const [wireframeMode, setWireframeMode_] = useState<'off' | 'manual' | 'auto'>('manual')
  const [saved, setSaved] = useState(false)

  const settingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    enabled: open && !!projectId,
    staleTime: 5_000,
  })

  const qaRoutingQuery = useQuery({
    queryKey: ['qa-routing', projectId],
    queryFn: () => getQaBugRouting(projectId),
    enabled: open && !!projectId,
    staleTime: 10_000,
  })

  const qaRoutingMutation = useMutation({
    mutationFn: (routing: 'pause' | 'auto') => setQaBugRouting(projectId, routing),
    onSuccess: (_d, routing) => {
      setQaBugRouting_(routing)
      queryClient.invalidateQueries({ queryKey: ['qa-routing', projectId] })
    },
  })

  const modelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: open && isConnected,
    staleTime: 60_000,
  })

  const models = modelsQuery.data?.models ?? []

  useEffect(() => {
    if (settingsQuery.data) setLocalSettings(settingsQuery.data)
  }, [settingsQuery.data])

  useEffect(() => {
    if (qaRoutingQuery.data) setQaBugRouting_(qaRoutingQuery.data)
  }, [qaRoutingQuery.data])

  useEffect(() => {
    if (settingsQuery.data?.design?.wireframe_mode) {
      setWireframeMode_(settingsQuery.data.design.wireframe_mode as 'off' | 'manual' | 'auto')
    }
  }, [settingsQuery.data])

  useEffect(() => {
    if (open) setSaved(false)
  }, [open])

  const saveMutation = useMutation({
    mutationFn: () => updateStageSettings(projectId, localSettings),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
      setLocalSettings(data)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    },
  })

  const handleModelChange = (stage: string, model: string) => {
    setLocalSettings(prev => ({
      ...prev,
      [stage]: { ...prev[stage], model_override: model || null },
    }))
    setSaved(false)
  }

  const handleApprovalChange = (stage: string, mode: 'manual' | 'auto') => {
    setLocalSettings(prev => ({
      ...prev,
      [stage]: { ...prev[stage], approval_mode: mode },
    }))
    setSaved(false)
  }

  const handleSetAllModels = (model: string) => {
    setLocalSettings(prev => {
      const next = { ...prev }
      for (const s of SETTABLE_STAGES) next[s.key] = { ...next[s.key], model_override: model || null }
      return next
    })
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

  const isLoading = settingsQuery.isLoading || modelsQuery.isLoading
  const autoCount = SETTABLE_STAGES.filter(s => localSettings[s.key]?.approval_mode === 'auto').length
  const overrideCount = SETTABLE_STAGES.filter(s => localSettings[s.key]?.model_override).length

  return (
    <Modal open={open} onClose={onClose} title="Stage Settings" className="max-w-3xl">
      <div className="space-y-md">
        {/* Summary bar */}
        <div className="flex items-center gap-md px-md py-sm rounded-lg bg-bg-primary/50 border border-border-subtle">
          <div className="flex items-center gap-sm">
            <Sparkles className="w-3.5 h-3.5 text-accent-purple" />
            <span className="text-xs text-text-tertiary">
              {overrideCount > 0 ? (
                <><span className="text-accent-purple font-medium">{overrideCount}</span> model override{overrideCount !== 1 ? 's' : ''}</>
              ) : 'No model overrides'}
            </span>
          </div>
          <span className="text-border">·</span>
          <div className="flex items-center gap-sm">
            <Shield className="w-3.5 h-3.5 text-accent-cyan" />
            <span className="text-xs text-text-tertiary">
              {autoCount > 0 ? (
                <><span className="text-accent-cyan font-medium">{autoCount}</span> auto-approve</>
              ) : 'All manual review'}
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-xl">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : (
          <>
            {/* Bulk actions */}
            <div className="flex items-center gap-sm flex-wrap">
              <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Bulk</span>
              <select
                onChange={(e) => handleSetAllModels(e.target.value)}
                className="text-xs bg-bg-tertiary border border-border rounded-md px-sm py-xs text-text-primary hover:border-accent-cyan/30 transition-colors focus:outline-none focus:border-accent-cyan/50 cursor-pointer"
                defaultValue=""
              >
                <option value="">Set all models…</option>
                <option value="">Department default</option>
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.name ?? m.id}</option>
                ))}
              </select>
              <div className="flex gap-xs">
                <button
                  type="button"
                  onClick={() => handleSetAllApproval('manual')}
                  className={cn(
                    'text-xs px-sm py-xs rounded-md border transition-all font-medium',
                    autoCount === 0
                      ? 'border-accent-amber/40 bg-accent-amber/10 text-accent-amber'
                      : 'border-border text-text-tertiary hover:text-text-secondary hover:border-border/80'
                  )}
                >
                  All Manual
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllApproval('auto')}
                  className={cn(
                    'text-xs px-sm py-xs rounded-md border transition-all font-medium',
                    autoCount === SETTABLE_STAGES.length
                      ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan'
                      : 'border-border text-text-tertiary hover:text-text-secondary hover:border-border/80'
                  )}
                >
                  All Auto
                </button>
              </div>
            </div>

            {/* Column headers + rows — scrollable on mobile */}
            <div className="overflow-x-auto -mx-md px-md">
            <div className="flex items-center gap-md px-sm min-w-[600px]">
              <div className="w-24 shrink-0" />
              <div className="flex-1 text-[10px] uppercase tracking-wider text-text-tertiary font-medium">Model</div>
              <div className="w-[100px] shrink-0 text-[10px] uppercase tracking-wider text-text-tertiary font-medium text-center">Review</div>
              <div className="w-[110px] shrink-0 text-[10px] uppercase tracking-wider text-text-tertiary font-medium text-center">Bug Routing</div>
              <div className="w-[120px] shrink-0 text-[10px] uppercase tracking-wider text-text-tertiary font-medium text-center">Wireframe</div>
            </div>

            {/* Stage rows */}
            <div className="space-y-xs min-w-[600px]">
              {SETTABLE_STAGES.map((stage, i) => {
                const setting = localSettings[stage.key] ?? { model_override: null, approval_mode: 'manual' }
                const hasOverride = !!setting.model_override
                const isAuto = setting.approval_mode === 'auto'

                return (
                  <motion.div
                    key={stage.key}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.03 }}
                    className={cn(
                      'flex items-center gap-md px-sm py-sm rounded-lg border transition-all',
                      'hover:bg-bg-hover/50',
                      hasOverride || isAuto
                        ? 'border-border bg-bg-tertiary/30'
                        : 'border-transparent bg-transparent',
                    )}
                  >
                    {/* Stage label */}
                    <div className="w-24 flex items-center gap-sm shrink-0">
                      <span className="text-base leading-none">{stage.emoji}</span>
                      <span className={cn(
                        'text-sm font-medium',
                        hasOverride || isAuto ? 'text-text-primary' : 'text-text-secondary'
                      )}>
                        {stage.label}
                      </span>
                    </div>

                    {/* Model dropdown */}
                    <div className="flex-1 min-w-0">
                      <select
                        value={setting.model_override ?? ''}
                        onChange={(e) => handleModelChange(stage.key, e.target.value)}
                        className={cn(
                          'w-full text-xs rounded-md px-sm py-xs transition-all cursor-pointer min-w-[140px]',
                          'focus:outline-none focus:ring-1 focus:ring-accent-cyan/30',
                          hasOverride
                            ? 'bg-accent-purple/5 border border-accent-purple/30 text-accent-purple'
                            : 'bg-bg-primary border border-border text-text-tertiary hover:border-border/80'
                        )}
                      >
                        <option value="">Department default</option>
                        {models.map(m => (
                          <option key={m.id} value={m.id}>{m.name ?? m.id}</option>
                        ))}
                      </select>
                    </div>

                    {/* Approval toggle */}
                    <div className="w-[100px] shrink-0 flex justify-center">
                      <button
                        type="button"
                        onClick={() => handleApprovalChange(stage.key, isAuto ? 'manual' : 'auto')}
                        className={cn(
                          'relative w-[88px] h-7 rounded-md border text-xs font-medium transition-all overflow-hidden',
                          isAuto
                            ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan shadow-glow-cyan'
                            : 'border-accent-amber/30 bg-accent-amber/5 text-accent-amber hover:bg-accent-amber/10'
                        )}
                      >
                        <span className="relative z-10">{isAuto ? '⚡ Auto' : '👁 Manual'}</span>
                      </button>
                    </div>

                    {/* Bug routing toggle — test stage only */}
                    <div className="w-[110px] shrink-0 flex justify-center">
                      {stage.key === 'test' ? (
                        <button
                          type="button"
                          onClick={() => {
                            const next = qaBugRouting === 'auto' ? 'pause' : 'auto'
                            setQaBugRouting_(next)
                            qaRoutingMutation.mutate(next)
                            setLocalSettings(prev => ({
                              ...prev,
                              test: { ...prev.test, qa_bug_routing: next },
                            }))
                          }}
                          className={cn(
                            'relative w-[98px] h-7 rounded-md border text-xs font-medium transition-all overflow-hidden flex items-center justify-center gap-1 whitespace-nowrap',
                            qaBugRouting === 'auto'
                              ? 'border-accent-green/40 bg-accent-green/10 text-accent-green'
                              : 'border-accent-purple/30 bg-accent-purple/5 text-accent-purple hover:bg-accent-purple/10'
                          )}
                          title={qaBugRouting === 'auto' ? 'Auto-resume: fix tasks run automatically' : 'Pause: CEO reviews bug fix tasks before they run'}
                        >
                          <Bug className="w-3 h-3" />
                          {qaBugRouting === 'auto' ? 'Auto-fix' : 'CEO Review'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-text-quaternary">—</span>
                      )}
                    </div>

                    {/* Wireframe mode toggle — design stage only */}
                    <div className="w-[120px] shrink-0 flex justify-center">
                      {stage.key === 'design' ? (
                        <button
                          type="button"
                          onClick={() => {
                            const cycle = { off: 'manual' as const, manual: 'auto' as const, auto: 'off' as const }
                            const next = cycle[wireframeMode]
                            setWireframeMode_(next)
                            setLocalSettings(prev => {
                              const updated = { ...prev, design: { ...prev.design, wireframe_mode: next } }
                              // Save immediately with updated settings
                              updateStageSettings(projectId, updated).then(data => {
                                queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
                                setLocalSettings(data)
                              })
                              return updated
                            })
                          }}
                          className={cn(
                            'relative w-[110px] h-7 rounded-md border text-xs font-medium transition-all overflow-hidden flex items-center justify-center gap-1 whitespace-nowrap',
                            wireframeMode === 'auto'
                              ? 'border-accent-green/40 bg-accent-green/10 text-accent-green'
                              : wireframeMode === 'manual'
                              ? 'border-accent-purple/30 bg-accent-purple/5 text-accent-purple hover:bg-accent-purple/10'
                              : 'border-border bg-bg-tertiary/50 text-text-tertiary hover:text-text-secondary'
                          )}
                          title={wireframeMode === 'auto' ? 'Wireframe auto-approves' : wireframeMode === 'manual' ? 'CEO reviews wireframe before build starts' : 'Wireframe tasks skipped'}
                        >
                          <Palette className="w-3 h-3" />
                          {wireframeMode === 'auto' ? '⚡ Auto' : wireframeMode === 'manual' ? '👁 CEO Review' : '⏭ Off'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-text-quaternary">—</span>
                      )}
                    </div>
                  </motion.div>
                )
              })}
            </div>
            </div>
          </>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-md border-t border-border">
          <AnimatePresence mode="wait">
            {saved && (
              <motion.div
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="flex items-center gap-xs text-accent-green text-xs font-medium"
              >
                <Check className="w-3.5 h-3.5" />
                Saved
              </motion.div>
            )}
            {saveMutation.isError && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-accent-red text-xs"
              >
                Failed to save
              </motion.span>
            )}
            {!saved && !saveMutation.isError && <div />}
          </AnimatePresence>

          <div className="flex gap-sm">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || isLoading}
              isLoading={saveMutation.isPending}
            >
              Save Settings
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
