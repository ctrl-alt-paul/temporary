/**
 * Ollama runtime settings — context length, max tokens, threads, GPU layers, keep alive.
 * Split into "Applied to Ollama" (sent on load) and "OpenClaw Config" (synced to OC files).
 */

import { Card, CardContent, CardHeader, CardTitle, Button, Badge, Input } from '@/components/ui'
import { Layers, Cpu, Info, Power, Trash2 } from 'lucide-react'

type Props = {
  contextLength: string
  maxTokens: string
  numThread: string
  numGpu: string
  keepAlive: string
  /** True when the currently active model is a cloud model — disables local-only settings. */
  isCloudActive: boolean
  /** True if an ollama provider is currently present in OC config. */
  hasProvider: boolean
  onContextLengthChange: (v: string) => void
  onMaxTokensChange: (v: string) => void
  onNumThreadChange: (v: string) => void
  onNumGpuChange: (v: string) => void
  onKeepAliveChange: (v: string) => void
  onSaveSettings: () => void
  onRemoveProvider: () => void
  saveMsg: string | null
}

export default function OllamaRuntimeSettings({
  contextLength, maxTokens, numThread, numGpu, keepAlive, isCloudActive, hasProvider,
  onContextLengthChange, onMaxTokensChange, onNumThreadChange, onNumGpuChange, onKeepAliveChange,
  onSaveSettings, onRemoveProvider, saveMsg,
}: Props) {
  return (
    <>
      {/* Load-time settings — sent to Ollama */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Layers className="w-4 h-4" />
            Load Settings
            <Badge variant="cyan">Applied to Ollama</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isCloudActive ? (
            <div className="flex items-start gap-2 p-3 bg-accent-blue/5 border border-accent-blue/20 rounded-lg">
              <Info className="w-4 h-4 text-accent-blue flex-shrink-0 mt-0.5" />
              <p className="text-xs text-text-secondary">
                The active model is a <strong>cloud model</strong> running on Ollama&apos;s servers.
                Local runtime settings (threads, GPU layers, keep alive) are ignored.
                Context and output token limits are enforced by the cloud — requested values
                may be capped.
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2 p-3 bg-accent-cyan/5 border border-accent-cyan/20 rounded-lg">
              <Info className="w-4 h-4 text-accent-cyan flex-shrink-0 mt-0.5" />
              <p className="text-xs text-text-secondary">
                These settings are passed to Ollama when you load a model. They are applied at load
                time via runtime options — Ollama does not persist them. Changing them here does not
                affect an already-loaded model until you reload.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Context Length"
              type="number"
              value={contextLength}
              onChange={e => onContextLengthChange(e.target.value)}
              placeholder="100000"
            />
            <Input
              label="Keep Alive"
              value={keepAlive}
              onChange={e => onKeepAliveChange(e.target.value)}
              placeholder="30m"
              disabled={isCloudActive}
            />
            <Input
              label="CPU Threads"
              type="number"
              value={numThread}
              onChange={e => onNumThreadChange(e.target.value)}
              placeholder="16"
              disabled={isCloudActive}
            />
            <Input
              label="GPU Layers"
              type="number"
              value={numGpu}
              onChange={e => onNumGpuChange(e.target.value)}
              placeholder="99"
              disabled={isCloudActive}
            />
          </div>
        </CardContent>
      </Card>

      {/* OC-only settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Cpu className="w-4 h-4" />
            OpenClaw Config
            <Badge variant="purple">OC Only</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 p-3 bg-accent-purple/5 border border-accent-purple/20 rounded-lg">
            <Info className="w-4 h-4 text-accent-purple flex-shrink-0 mt-0.5" />
            <p className="text-xs text-text-secondary">
              These settings are saved to OpenClaw config files only (openclaw.json &amp; models.json).
              They are <strong>not</strong> sent to Ollama.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Max Output Tokens"
              type="number"
              value={maxTokens}
              onChange={e => onMaxTokensChange(e.target.value)}
              placeholder="16000"
            />
          </div>

          <div className="flex flex-wrap gap-2 items-center pt-2">
            <Button variant="primary" size="sm" onClick={onSaveSettings}>
              <Power className="w-3.5 h-3.5" />
              Save & Sync Config
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={onRemoveProvider}
              disabled={!hasProvider}
              title="Remove the ollama provider from openclaw.json and models.json"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove from OpenClaw
            </Button>
            {saveMsg && (
              <span className={`text-sm ${saveMsg.includes('Failed') ? 'text-accent-red' : 'text-accent-green'}`}>
                {saveMsg}
              </span>
            )}
          </div>

          <p className="text-xs text-text-tertiary">
            Context length is also synced to OC config when you load a model.
            Max output tokens is used by OpenClaw for response budgeting.
          </p>
        </CardContent>
      </Card>
    </>
  )
}
