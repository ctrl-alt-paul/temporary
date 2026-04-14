/**
 * Ollama pull model section — input for model ID and pull action with streaming progress.
 */

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, Button, Input, Badge } from '@/components/ui'
import { Download, AlertCircle, AlertTriangle, CheckCircle, Library, X } from 'lucide-react'
import { getOllamaCapabilities, type OllamaPullProgress } from '@/services/OllamaService'
import OllamaLibraryDialog from './OllamaLibraryDialog'
import { tagToChips, type TagChip } from './tagInfo'

/** Colour-coded pill for a tag attribute. Mirrors the one in OllamaLibraryDialog. */
function ChipPill({ chip }: { chip: TagChip }) {
  const toneClass = {
    blue:   'bg-accent-blue/10 text-accent-blue border-accent-blue/20',
    green:  'bg-accent-green/10 text-accent-green border-accent-green/25',
    amber:  'bg-accent-amber/10 text-accent-amber border-accent-amber/25',
    red:    'bg-accent-red/10 text-accent-red border-accent-red/25',
    purple: 'bg-accent-purple/10 text-accent-purple border-accent-purple/25',
    cyan:   'bg-accent-cyan/10 text-accent-cyan border-accent-cyan/25',
    gray:   'bg-bg-tertiary text-text-secondary border-border',
  }[chip.tone]
  return (
    <span
      title={chip.tooltip}
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${toneClass}`}
    >
      {chip.label}
    </span>
  )
}

type Props = {
  isPulling: boolean
  pullProgress: OllamaPullProgress | null
  pullError: string | null
  pullSuccess: boolean
  pullingModel: string | null
  host: string
  port: number
  onPull: (model: string) => void
  onCancel: () => void
}

/** Format bytes to GB/MB for display. */
function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(0)} KB`
  return `${bytes} B`
}

export default function OllamaPullModel({
  isPulling, pullProgress, pullError, pullSuccess, pullingModel, host, port, onPull, onCancel,
}: Props) {
  const [modelId, setModelId] = useState('')
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [capabilities, setCapabilities] = useState<string[] | null>(null)
  const [checkingCaps, setCheckingCaps] = useState(false)

  // Debounced capability check on manual input
  useEffect(() => {
    const trimmed = modelId.trim()
    if (!trimmed || isPulling) {
      setCapabilities(null)
      return
    }
    setCheckingCaps(true)
    const t = setTimeout(() => {
      getOllamaCapabilities(trimmed, host, port)
        .then((r) => setCapabilities(r.capabilities))
        .catch(() => setCapabilities([]))
        .finally(() => setCheckingCaps(false))
    }, 500)
    return () => clearTimeout(t)
  }, [modelId, host, port, isPulling])

  const handlePull = () => {
    const trimmed = modelId.trim()
    if (trimmed) onPull(trimmed)
  }

  const hasCaps = capabilities != null && capabilities.length > 0
  const lacksTools = hasCaps && !capabilities!.includes('tools')
  const typedTag = modelId.trim().split(':')[1] || ''
  const typedChips = tagToChips(typedTag)
  const typedRecommended = typedChips.some((c) => c.recommended)

  const progressPct = pullProgress?.total && pullProgress?.completed
    ? Math.round((pullProgress.completed / pullProgress.total) * 100)
    : null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Download className="w-4 h-4" />
          Pull Model
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-3">
          <div className="flex-1">
            <Input
              label="Model ID"
              value={modelId}
              onChange={e => setModelId(e.target.value)}
              placeholder="gemma3:27b"
              disabled={isPulling}
              onKeyDown={e => e.key === 'Enter' && handlePull()}
            />
            {typedChips.length > 0 && !isPulling && (
              <div className="mt-1.5 flex flex-wrap gap-1 items-center">
                {typedRecommended && (
                  <span className="text-[10px] uppercase tracking-wide font-semibold text-accent-green mr-1">
                    ★ Recommended
                  </span>
                )}
                {typedChips.map((chip, i) => <ChipPill key={i} chip={chip} />)}
              </div>
            )}
            {modelId.trim() && !isPulling && (
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-xs">
                {checkingCaps ? (
                  <span className="text-text-tertiary">Checking capabilities…</span>
                ) : hasCaps ? (
                  <>
                    <span className="text-text-tertiary">Capabilities:</span>
                    {capabilities!.map((c) => (
                      <Badge
                        key={c}
                        variant={c === 'tools' ? 'green' : c === 'vision' ? 'purple' : 'default'}
                      >
                        {c}
                      </Badge>
                    ))}
                  </>
                ) : capabilities != null ? (
                  <span className="text-text-tertiary">Capabilities unknown</span>
                ) : null}
              </div>
            )}
            {lacksTools && !isPulling && (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-accent-amber">
                <AlertTriangle className="w-3 h-3" />
                This model does not support tools — OpenClaw agent tasks will fail with a format error.
              </p>
            )}
          </div>
          <div className="flex items-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLibraryOpen(true)}
              disabled={isPulling}
            >
              <Library className="w-3.5 h-3.5" />
              Browse
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handlePull}
              disabled={isPulling || !modelId.trim()}
              isLoading={isPulling}
            >
              <Download className="w-3.5 h-3.5" />
              Pull
            </Button>
          </div>
        </div>

        <OllamaLibraryDialog
          open={libraryOpen}
          onClose={() => setLibraryOpen(false)}
          onPull={onPull}
          pullingModel={pullingModel}
        />

        {isPulling && (
          <div className="p-3 rounded-lg border border-accent-cyan/30 bg-accent-cyan/5 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Download className="w-3.5 h-3.5 text-accent-cyan flex-shrink-0 animate-pulse" />
                <span className="font-medium text-text-primary truncate">
                  {pullingModel ? `Pulling ${pullingModel}` : 'Pulling...'}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                {progressPct != null && (
                  <span className="text-accent-cyan font-medium">{progressPct}%</span>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onCancel}
                  title="Cancel pull — partial download files stay on the Ollama host and will resume if you re-pull this model"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </Button>
              </div>
            </div>

            {/* Progress bar — determinate when completed is known, indeterminate stripe otherwise */}
            {progressPct != null ? (
              <div className="w-full h-1.5 bg-bg-tertiary rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent-cyan rounded-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            ) : (
              <div className="w-full h-1.5 bg-bg-tertiary rounded-full overflow-hidden relative">
                <div className="absolute inset-y-0 w-1/3 bg-accent-cyan/60 animate-[slide_1.5s_ease-in-out_infinite]" />
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-text-tertiary">
              <span className="truncate">{pullProgress?.status || 'Connecting...'}</span>
              {pullProgress?.total != null && (
                <span className="flex-shrink-0 ml-2">
                  {pullProgress.completed != null
                    ? `${formatBytes(pullProgress.completed)} / ${formatBytes(pullProgress.total)}`
                    : formatBytes(pullProgress.total)}
                </span>
              )}
            </div>
          </div>
        )}

        {pullError && (
          <div className="flex items-center gap-2 p-3 bg-accent-red/10 rounded-lg">
            <AlertCircle className="w-4 h-4 text-accent-red flex-shrink-0" />
            <p className="text-xs text-accent-red">{pullError}</p>
          </div>
        )}

        {pullSuccess && !isPulling && (
          <div className="flex items-center gap-2 p-3 bg-accent-green/10 rounded-lg">
            <CheckCircle className="w-4 h-4 text-accent-green flex-shrink-0" />
            <p className="text-xs text-accent-green">Model pulled successfully.</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
