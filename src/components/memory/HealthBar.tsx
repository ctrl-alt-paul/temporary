/**
 * @module HealthBar
 * Displays memory-index health stats (doc count, vector count, last update,
 * GPU info, index size) and a Re-index action button.
 */

import { Database, Brain, Clock, Cpu, RefreshCw, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui'
import type { MemoryStatus } from '@/services/MemoryService'

export interface HealthBarProps {
  status: MemoryStatus | undefined
  onReindex: () => void
  reindexing: boolean
}

export function HealthBar({ status, onReindex, reindexing }: HealthBarProps) {
  if (!status) return null
  return (
    <div className="flex items-center gap-4 px-4 py-2.5 bg-bg-secondary border border-border rounded-lg text-xs text-text-secondary flex-wrap">
      <div className="flex items-center gap-1.5">
        <Database className="w-3.5 h-3.5 text-accent-cyan" />
        <span className="text-text-primary font-medium">{status.totalDocs ?? '—'}</span>
        <span>docs</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Brain className="w-3.5 h-3.5 text-accent-purple" />
        <span className="text-text-primary font-medium">{status.totalVectors ?? '—'}</span>
        <span>vectors</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Clock className="w-3.5 h-3.5 text-text-tertiary" />
        <span>updated {status.lastUpdated ?? '—'}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Cpu className="w-3.5 h-3.5 text-text-tertiary" />
        <span>{status.gpu?.includes('none') ? 'CPU only' : status.gpu ?? '—'}</span>
      </div>
      {status.indexSizeKb && (
        <span className="text-text-tertiary">{status.indexSizeKb}</span>
      )}
      <div className="ml-auto">
        <Button
          variant="ghost"
          size="sm"
          onClick={onReindex}
          disabled={reindexing}
          className="h-7 text-xs"
        >
          {reindexing
            ? <><Loader2 className="w-3 h-3 animate-spin" /> Indexing…</>
            : <><RefreshCw className="w-3 h-3" /> Re-index</>}
        </Button>
      </div>
    </div>
  )
}
