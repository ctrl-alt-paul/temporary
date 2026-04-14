/**
 * Ollama model library — list of installed models with load/inspect/sync/delete actions.
 * Filters out embedding models per spec.
 */

import {
  Card, CardContent, CardHeader, CardTitle, Button, Badge, EmptyState,
} from '@/components/ui'
import {
  HardDrive, RefreshCw, Play, CheckCircle, AlertCircle, Search, Trash2, ArrowUpCircle,
} from 'lucide-react'
import type { OllamaModel, OllamaRunningModel } from '@/services/OllamaService'
import { tagToChips, explainTag, type TagChip } from './tagInfo'

/** Colour-coded pill for a tag attribute. */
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
  models: OllamaModel[]
  runningModels: OllamaRunningModel[]
  /** Model currently synced to OpenClaw config. */
  syncedModelId: string | null
  isLoading: boolean
  isError: boolean
  host: string
  port: string
  loadingModel: string | null
  deletingModel: string | null
  syncingModel: string | null
  onLoad: (model: OllamaModel) => void
  onInspect: (model: OllamaModel) => void
  onSync: (model: OllamaModel) => void
  onDelete: (model: OllamaModel) => void
  loadError: string | null
  loadSuccess: string | null
}

/** Format bytes to a human-readable size string. */
function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`
  return `${bytes} B`
}

/** Check if a model is an embedding model by family. */
function isEmbeddingModel(model: OllamaModel): boolean {
  const name = model.name.toLowerCase()
  return name.includes('embed') || (model.family || '').toLowerCase().includes('bert')
}

export default function OllamaModelLibrary({
  models, runningModels, syncedModelId, isLoading, isError, host, port,
  loadingModel, deletingModel, syncingModel,
  onLoad, onInspect, onSync, onDelete,
  loadError, loadSuccess,
}: Props) {
  const llmModels = models.filter((m) => !isEmbeddingModel(m))

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="w-4 h-4" />
          Model Library
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {isLoading && !models.length ? (
          <div className="flex items-center justify-center py-8">
            <RefreshCw className="w-5 h-5 text-text-tertiary animate-spin" />
          </div>
        ) : isError ? (
          <EmptyState
            icon={AlertCircle}
            message="Cannot reach Ollama"
            description={`Check that Ollama is running at ${host}:${port}.`}
          />
        ) : llmModels.length === 0 ? (
          <EmptyState
            icon={HardDrive}
            message="No models found"
            description="Pull a model using the section below to get started."
          />
        ) : (
          <div className="space-y-2">
            {llmModels.map((model) => {
              const isRunning = runningModels.some((r) => r.name === model.name)
              const isSynced = syncedModelId === model.name
              return (
                <ModelRow
                  key={model.name}
                  model={model}
                  isRunning={isRunning}
                  isSynced={isSynced}
                  isLoadTarget={loadingModel === model.name}
                  isDeleteTarget={deletingModel === model.name}
                  isSyncTarget={syncingModel === model.name}
                  onLoad={() => onLoad(model)}
                  onInspect={() => onInspect(model)}
                  onSync={() => onSync(model)}
                  onDelete={() => onDelete(model)}
                />
              )
            })}
          </div>
        )}

        {loadError && (
          <div className="flex items-center gap-2 p-3 bg-accent-red/10 rounded-lg mt-3">
            <AlertCircle className="w-4 h-4 text-accent-red flex-shrink-0" />
            <p className="text-xs text-accent-red">{loadError}</p>
          </div>
        )}

        {loadSuccess && (
          <div className="flex items-center gap-2 p-3 bg-accent-green/10 rounded-lg mt-3">
            <CheckCircle className="w-4 h-4 text-accent-green flex-shrink-0" />
            <p className="text-xs text-accent-green">{loadSuccess}</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Model Row ──────────────────────────────────────────────────────────────

function ModelRow({
  model, isRunning, isSynced, isLoadTarget, isDeleteTarget, isSyncTarget,
  onLoad, onInspect, onSync, onDelete,
}: {
  model: OllamaModel
  isRunning: boolean
  isSynced: boolean
  isLoadTarget: boolean
  isDeleteTarget: boolean
  isSyncTarget: boolean
  onLoad: () => void
  onInspect: () => void
  onSync: () => void
  onDelete: () => void
}) {
  const isActive = isRunning || isSynced
  const tag = model.name.split(':')[1] || ''
  const chips = tagToChips(tag)
  const isRecommended = chips.some((c) => c.recommended)

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${
      isActive
        ? 'border-accent-cyan/30 bg-accent-cyan/5'
        : 'border-border bg-bg-tertiary hover:bg-bg-hover'
    }`}>
      <div className="flex items-center gap-3 min-w-0">
        {isActive ? (
          <CheckCircle className="w-4 h-4 text-accent-green flex-shrink-0" />
        ) : (
          <HardDrive className="w-4 h-4 text-text-tertiary flex-shrink-0" />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium text-text-primary truncate" title={explainTag(tag)}>
              {model.name}
            </p>
            {isRecommended && (
              <span className="text-[10px] uppercase tracking-wide font-semibold text-accent-green">
                ★ Recommended
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            {isRunning && <Badge variant="green" dot>Running</Badge>}
            {isSynced && <Badge variant="cyan" dot>Synced to OC</Badge>}
            <Badge variant="default">{formatSize(model.size)}</Badge>
            {chips.map((chip, i) => <ChipPill key={i} chip={chip} />)}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        <Button variant="ghost" size="sm" onClick={onInspect} title="Inspect model details">
          <Search className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="ghost" size="sm" onClick={onSync}
          disabled={isSyncTarget}
          isLoading={isSyncTarget}
          title="Sync to OpenClaw config"
        >
          <ArrowUpCircle className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="ghost" size="sm" onClick={onDelete}
          disabled={isDeleteTarget || isRunning}
          isLoading={isDeleteTarget}
          title="Delete model"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant={isActive ? 'secondary' : 'primary'}
          size="sm"
          onClick={onLoad}
          disabled={isRunning || isLoadTarget}
          isLoading={isLoadTarget}
        >
          {isActive ? (
            <>
              <CheckCircle className="w-3.5 h-3.5" />
              Active
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" />
              Load
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
