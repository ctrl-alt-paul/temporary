/**
 * Displays the currently loaded Ollama model with badges and an unload action.
 * Animated entry/exit via framer-motion.
 */

import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, Button, Badge } from '@/components/ui'
import { Zap, Power, MemoryStick, HardDrive, Clock } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import type { OllamaRunningModel } from '@/services/OllamaService'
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
  activeModel: OllamaRunningModel | null
  /** Model currently synced to OpenClaw config. May differ from activeModel when running a cloud model. */
  syncedModelId: string | null
  runtimeSummary: { contextLength: string; keepAlive: string; numThread: string; numGpu: string }
  isUnloading: boolean
  onUnload: () => void
}

/** Format bytes to a human-readable size string. */
function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`
  return `${bytes} B`
}

/** Compute human-readable "time until keep-alive expires" from an ISO timestamp. */
function formatKeepAlive(expiresAt: string | undefined): string | null {
  if (!expiresAt) return null
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (!Number.isFinite(ms) || ms <= 0) return 'expiring'
  const secs = Math.floor(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m ${secs % 60}s`
  const hours = Math.floor(mins / 60)
  return `${hours}h ${mins % 60}m`
}

/** Live ticking hook — re-renders every 1s so countdown displays stay fresh. */
function useTicker(enabled: boolean) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [enabled])
}

export default function OllamaActiveModel({ activeModel, syncedModelId, runtimeSummary, isUnloading, onUnload }: Props) {
  // Re-render every second so the keep-alive countdown stays fresh
  useTicker(activeModel != null)

  // Show the card when either a model is running locally OR one is synced to OC (e.g. cloud)
  if (!activeModel && !syncedModelId) return null

  const displayName = activeModel?.name ?? syncedModelId ?? ''
  const isRunningLocally = activeModel != null
  const tag = displayName.split(':')[1] || ''
  const chips = tagToChips(tag)

  // Memory stats from /api/ps: `size` = total loaded (RAM + VRAM combined),
  // `size_vram` = bytes in VRAM. The difference is system RAM.
  const totalBytes = activeModel?.size ?? 0
  const vramBytes = activeModel?.size_vram ?? 0
  const ramBytes = Math.max(totalBytes - vramBytes, 0)
  const vramPct = totalBytes > 0 ? Math.round((vramBytes / totalBytes) * 100) : 0
  const keepAliveStr = formatKeepAlive(activeModel?.expires_at)

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key="ollama-active"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.2 }}
      >
        <Card accent="cyan" glow>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-accent-cyan" />
              Active Model
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <p className="text-base font-medium text-text-primary" title={explainTag(tag)}>
                  {displayName}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  {isRunningLocally && <Badge variant="green" dot>Running</Badge>}
                  {syncedModelId === displayName && <Badge variant="cyan">Synced to OpenClaw</Badge>}
                  {chips.map((chip, i) => <ChipPill key={i} chip={chip} />)}
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={onUnload}
                disabled={isUnloading}
                isLoading={isUnloading}
                title={isRunningLocally ? 'Unload from Ollama and clear OC sync' : 'Clear from OpenClaw config'}
              >
                <Power className="w-3.5 h-3.5" />
                {isRunningLocally ? 'Unload' : 'Clear'}
              </Button>
            </div>

            {/* Live memory + keep-alive stats (only for locally running models) */}
            {isRunningLocally && totalBytes > 0 && (
              <div className="p-3 bg-bg-tertiary rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-text-secondary">Memory</p>
                  <p className="text-xs text-text-tertiary">
                    Total: <span className="text-text-primary font-medium">{formatSize(totalBytes)}</span>
                  </p>
                </div>

                {/* VRAM / RAM split bar */}
                <div
                  className="w-full h-2 rounded-full overflow-hidden flex bg-bg-secondary"
                  title={`VRAM: ${formatSize(vramBytes)} (${vramPct}%) · System RAM: ${formatSize(ramBytes)} (${100 - vramPct}%)`}
                >
                  <div className="h-full bg-accent-cyan" style={{ width: `${vramPct}%` }} />
                  <div className="h-full bg-accent-purple" style={{ width: `${100 - vramPct}%` }} />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <HardDrive className="w-3 h-3 text-accent-cyan" />
                    <span className="text-text-tertiary">VRAM:</span>
                    <span className="text-text-primary font-medium">{formatSize(vramBytes)}</span>
                    <span className="text-text-tertiary">({vramPct}%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <MemoryStick className="w-3 h-3 text-accent-purple" />
                    <span className="text-text-tertiary">System RAM:</span>
                    <span className="text-text-primary font-medium">{formatSize(ramBytes)}</span>
                    <span className="text-text-tertiary">({100 - vramPct}%)</span>
                  </div>
                </div>

                {keepAliveStr && (
                  <div className="flex items-center gap-1.5 text-xs pt-1 border-t border-border">
                    <Clock className="w-3 h-3 text-accent-amber" />
                    <span className="text-text-tertiary">Keep-alive expires in:</span>
                    <span className={`font-medium ${keepAliveStr === 'expiring' ? 'text-accent-amber' : 'text-text-primary'}`}>
                      {keepAliveStr}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="p-3 bg-bg-tertiary rounded-lg">
              <p className="text-xs font-medium text-text-secondary mb-2">Runtime Settings</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <span className="text-text-tertiary">Context: </span>
                  <span className="text-text-primary">{runtimeSummary.contextLength}</span>
                </div>
                <div>
                  <span className="text-text-tertiary">Keep Alive: </span>
                  <span className="text-text-primary">{runtimeSummary.keepAlive}</span>
                </div>
                <div>
                  <span className="text-text-tertiary">Threads: </span>
                  <span className="text-text-primary">{runtimeSummary.numThread}</span>
                </div>
                <div>
                  <span className="text-text-tertiary">GPU Layers: </span>
                  <span className="text-text-primary">{runtimeSummary.numGpu}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </AnimatePresence>
  )
}
