/**
 * StageSettingsDialog — per-project, per-stage model override and approval mode.
 * Shows all task stages (spec → grow) with dropdowns for model and approval.
 */
import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal, Button } from '@/components/ui'
import { getStageSettings, updateStageSettings } from '@/services/ProjectService'
import type { StageSettingsMap } from '@/services/ProjectService'
import { listModels } from '@/services/ModelService'
import { useGatewayStatus } from '@/hooks/useGatewayStatus'
import { Loader2, Check } from 'lucide-react'

// Task stages that support settings (excludes idea/brief which are pre-project)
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
  const [saved, setSaved] = useState(false)

  const settingsQuery = useQuery({
    queryKey: ['stage-settings', projectId],
    queryFn: () => getStageSettings(projectId),
    enabled: open && !!projectId,
    staleTime: 5_000,
  })

  const modelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    enabled: open && isConnected,
    staleTime: 60_000,
  })

  const models = modelsQuery.data?.models ?? []

  // Sync local state when server data loads
  useEffect(() => {
    if (settingsQuery.data) {
      setLocalSettings(settingsQuery.data)
    }
  }, [settingsQuery.data])

  // Reset saved indicator when dialog opens
  useEffect(() => {
    if (open) setSaved(false)
  }, [open])

  const saveMutation = useMutation({
    mutationFn: () => updateStageSettings(projectId, localSettings),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['stage-settings', projectId] })
      setLocalSettings(data)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    },
  })

  const handleModelChange = (stage: string, model: string) => {
    setLocalSettings(prev => ({
      ...prev,
      [stage]: {
        ...prev[stage],
        model_override: model || null,
      },
    }))
    setSaved(false)
  }

  const handleApprovalChange = (stage: string, mode: 'manual' | 'auto') => {
    setLocalSettings(prev => ({
      ...prev,
      [stage]: {
        ...prev[stage],
        approval_mode: mode,
      },
    }))
    setSaved(false)
  }

  const handleSetAllModels = (model: string) => {
    setLocalSettings(prev => {
      const next = { ...prev }
      for (const stage of SETTABLE_STAGES) {
        next[stage.key] = { ...next[stage.key], model_override: model || null }
      }
      return next
    })
    setSaved(false)
  }

  const handleSetAllApproval = (mode: 'manual' | 'auto') => {
    setLocalSettings(prev => {
      const next = { ...prev }
      for (const stage of SETTABLE_STAGES) {
        next[stage.key] = { ...next[stage.key], approval_mode: mode }
      }
      return next
    })
    setSaved(false)
  }

  const isLoading = settingsQuery.isLoading || modelsQuery.isLoading

  return (
    <Modal open={open} onClose={onClose} title="Stage Settings">
      <div className="space-y-4 min-w-[500px]">
        <p className="text-xs text-text-tertiary">
          Override model and approval mode per stage. Defaults come from department settings.
        </p>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
          </div>
        ) : (
          <>
            {/* Bulk actions */}
            <div className="flex items-center gap-3 pb-2 border-b border-border">
              <span className="text-xs text-text-tertiary font-medium">Set all:</span>
              <select
                onChange={(e) => handleSetAllModels(e.target.value)}
                className="text-xs bg-bg-tertiary border border-border rounded px-2 py-1 text-text-primary"
                defaultValue=""
              >
                <option value="">Model...</option>
                <option value="">Use department default</option>
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.name ?? m.id}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleSetAllApproval('manual')}
                className="text-xs px-2 py-1 rounded border border-border text-text-secondary hover:bg-bg-tertiary transition-colors"
              >
                All Manual
              </button>
              <button
                type="button"
                onClick={() => handleSetAllApproval('auto')}
                className="text-xs px-2 py-1 rounded border border-accent-cyan/30 text-accent-cyan hover:bg-accent-cyan/10 transition-colors"
              >
                All Auto
              </button>
            </div>

            {/* Per-stage rows */}
            <div className="space-y-2">
              {SETTABLE_STAGES.map(stage => {
                const setting = localSettings[stage.key] ?? { model_override: null, approval_mode: 'manual' }
                return (
                  <div key={stage.key} className="flex items-center gap-3 py-1.5">
                    {/* Stage label */}
                    <div className="w-24 flex items-center gap-1.5 shrink-0">
                      <span className="text-sm">{stage.emoji}</span>
                      <span className="text-sm font-medium text-text-primary">{stage.label}</span>
                    </div>

                    {/* Model dropdown */}
                    <select
                      value={setting.model_override ?? ''}
                      onChange={(e) => handleModelChange(stage.key, e.target.value)}
                      className="flex-1 min-w-0 text-xs bg-bg-tertiary border border-border rounded-md px-2 py-1.5 text-text-primary"
                    >
                      <option value="">Department default</option>
                      {models.map(m => (
                        <option key={m.id} value={m.id}>{m.name ?? m.id}</option>
                      ))}
                    </select>

                    {/* Approval toggle */}
                    <div className="flex items-center shrink-0">
                      <button
                        type="button"
                        onClick={() => handleApprovalChange(stage.key, setting.approval_mode === 'manual' ? 'auto' : 'manual')}
                        className={`text-xs px-3 py-1.5 rounded-md border transition-colors font-medium ${
                          setting.approval_mode === 'auto'
                            ? 'border-accent-cyan/40 bg-accent-cyan/10 text-accent-cyan'
                            : 'border-border bg-bg-tertiary text-text-secondary hover:bg-bg-secondary'
                        }`}
                      >
                        {setting.approval_mode === 'auto' ? 'Auto' : 'Manual'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border">
          <div className="text-xs text-text-tertiary">
            {saved && (
              <span className="flex items-center gap-1 text-accent-green">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
            {saveMutation.isError && (
              <span className="text-accent-red">Failed to save. Try again.</span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending || isLoading}
            >
              {saveMutation.isPending ? (
                <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...</>
              ) : (
                'Save'
              )}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
