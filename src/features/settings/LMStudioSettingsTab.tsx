/**
 * LM Studio Settings Tab — manage remote LM Studio models and sync to OpenClaw config.
 *
 * Settings are split into two categories:
 * 1. "Applied to LM Studio" — sent to the LMS v1 REST API during model load
 *    (context_length, eval_batch_size, flash_attention, offload_kv_cache_to_gpu)
 * 2. "OpenClaw only" — persisted in OC config files but NOT sent to LMS
 *    (max_tokens — OC uses this for output budgeting)
 */

import { useState, useEffect, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Card, CardContent, CardHeader, CardTitle, Button, Badge, Input, EmptyState,
  ConfirmDialog,
} from '@/components/ui'
import {
  Cpu, RefreshCw, Play, CheckCircle, AlertCircle, HardDrive, Layers, Zap,
  Server, Info, Power, Trash2,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { ToggleSwitch } from '@/components/ui/ToggleSwitch'
import {
  getLmStudioSettings, listLmsModels, loadLmsModel, saveLmsSettings,
  clearLmStudioProvider,
  type LMSModel, type LMSSettings, type LMSLoadedInstance,
} from '@/services/LMStudioService'

// ─── Component ──────────────────────────────────────────────────────────────

export default function LMStudioSettingsTab() {
  const qc = useQueryClient()

  // Connection settings state
  const [host, setHost] = useState('192.168.1.10')
  const [port, setPort] = useState('1234')

  // LMS load-time settings (applied to LM Studio via REST API)
  const [contextLength, setContextLength] = useState('32768')
  const [evalBatchSize, setEvalBatchSize] = useState('512')
  const [flashAttention, setFlashAttention] = useState(true)
  const [kvCacheOffloadToGpu, setKvCacheOffloadToGpu] = useState(true)

  // OC-only settings (synced to openclaw.json + models.json, not sent to LMS)
  const [maxTokens, setMaxTokens] = useState('4096')

  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const [confirmRemoveProvider, setConfirmRemoveProvider] = useState(false)

  // Load saved settings on mount
  useEffect(() => {
    getLmStudioSettings()
      .then((s: LMSSettings) => {
        setHost(s.host)
        setPort(String(s.port))
        setContextLength(String(s.contextLength))
        setMaxTokens(String(s.maxTokens))
        setEvalBatchSize(String(s.evalBatchSize))
        setFlashAttention(s.flashAttention)
        setKvCacheOffloadToGpu(s.kvCacheOffloadToGpu)
      })
      .catch(() => {})
  }, [])

  // Fetch models from LM Studio
  const modelsQ = useQuery({
    queryKey: ['lms-models', host, port],
    queryFn: () => listLmsModels(host, parseInt(port, 10)),
    enabled: !!host && !!port,
    refetchInterval: 15_000,
    retry: 1,
  })

  const models: LMSModel[] = modelsQ.data?.models ?? []
  const loadedInstances: LMSLoadedInstance[] = modelsQ.data?.loadedInstances ?? []
  const isConnected = modelsQ.isSuccess && !modelsQ.isError

  // Load model mutation
  const loadMut = useMutation({
    mutationFn: loadLmsModel,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lms-models'] })
      qc.invalidateQueries({ queryKey: ['models'] })
    },
  })

  const handleLoadModel = useCallback((model: LMSModel) => {
    loadMut.mutate({
      host,
      port: parseInt(port, 10),
      modelId: model.id,
      name: model.id,
      contextLength: parseInt(contextLength, 10) || 32768,
      maxTokens: parseInt(maxTokens, 10) || 4096,
      evalBatchSize: parseInt(evalBatchSize, 10) || 512,
      flashAttention,
      kvCacheOffloadToGpu,
    })
  }, [host, port, contextLength, maxTokens, evalBatchSize, flashAttention, kvCacheOffloadToGpu, loadMut])

  const handleSaveSettings = useCallback(async () => {
    const loadedModel = loadedInstances[0]
    try {
      await saveLmsSettings({
        host,
        port: parseInt(port, 10),
        modelId: loadedModel?.modelId,
        name: loadedModel?.modelId,
        contextLength: parseInt(contextLength, 10) || 32768,
        maxTokens: parseInt(maxTokens, 10) || 4096,
      })
      setSaveMsg('Settings saved & synced')
      qc.invalidateQueries({ queryKey: ['models'] })
      setTimeout(() => setSaveMsg(null), 2500)
    } catch {
      setSaveMsg('Failed to save')
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }, [host, port, contextLength, maxTokens, loadedInstances, qc])

  const handleRefresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['lms-models'] })
  }, [qc])

  const handleRemoveProvider = useCallback(async () => {
    setConfirmRemoveProvider(false)
    try {
      await clearLmStudioProvider()
      setSaveMsg('Removed lm-studio provider from OpenClaw')
      qc.invalidateQueries({ queryKey: ['models'] })
      setTimeout(() => setSaveMsg(null), 2500)
    } catch {
      setSaveMsg('Failed to remove provider')
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }, [qc])

  // Derive the single loaded model (if any) from loadedInstances
  const activeInstance = loadedInstances[0] ?? null
  const activeModel = activeInstance ? models.find(m => m.id === activeInstance.modelId) : null

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Connection & Status */}
      <Card accent={isConnected ? 'green' : 'red'}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Server className="w-4 h-4" />
            LM Studio Connection
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-bg-tertiary rounded-lg">
            <div className="flex items-center gap-3">
              <div className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-accent-green animate-pulse' : modelsQ.isLoading ? 'bg-accent-amber animate-pulse' : 'bg-accent-red'}`} />
              <div>
                <p className="text-sm font-medium text-text-primary">
                  {isConnected ? 'Connected' : modelsQ.isLoading ? 'Connecting...' : 'Disconnected'}
                </p>
                <p className="text-xs text-text-tertiary">
                  {host}:{port} &middot; {models.length} model{models.length !== 1 ? 's' : ''} available
                  {activeInstance ? ` \u00b7 1 loaded` : ''}
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={handleRefresh} disabled={modelsQ.isFetching}>
              <RefreshCw className={`w-4 h-4 ${modelsQ.isFetching ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Host"
              value={host}
              onChange={e => setHost(e.target.value)}
              placeholder="192.168.1.10"
            />
            <Input
              label="Port"
              type="number"
              value={port}
              onChange={e => setPort(e.target.value)}
              placeholder="1234"
            />
          </div>
        </CardContent>
      </Card>

      {/* Active Model */}
      <AnimatePresence mode="wait">
        {activeModel && activeInstance && (
          <motion.div
            key="active-model"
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
                    <p className="text-base font-medium text-text-primary">{activeModel.id}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="green" dot>Loaded</Badge>
                      {activeModel.arch && <Badge variant="default">{activeModel.arch}</Badge>}
                      {activeModel.quantization && <Badge variant="purple">{activeModel.quantization}</Badge>}
                      {activeModel.type && <Badge variant="blue">{activeModel.type}</Badge>}
                    </div>
                  </div>
                  <div className="flex gap-4 text-xs text-text-tertiary">
                    {activeModel.max_context_length && (
                      <div className="text-center">
                        <p className="text-text-primary text-sm font-medium">{(activeModel.max_context_length / 1024).toFixed(0)}K</p>
                        <p>Max Ctx</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Show loaded config from the instance */}
                {activeInstance.config && Object.keys(activeInstance.config).length > 0 && (
                  <div className="p-3 bg-bg-tertiary rounded-lg">
                    <p className="text-xs font-medium text-text-secondary mb-2">Loaded Config</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {Object.entries(activeInstance.config).map(([key, val]) => (
                        <div key={key}>
                          <span className="text-text-tertiary">{key}: </span>
                          <span className="text-text-primary">{String(val)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Model Library */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="w-4 h-4" />
            Model Library
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {modelsQ.isLoading && !models.length ? (
            <div className="flex items-center justify-center py-8">
              <RefreshCw className="w-5 h-5 text-text-tertiary animate-spin" />
            </div>
          ) : modelsQ.isError ? (
            <EmptyState
              icon={AlertCircle}
              message="Cannot reach LM Studio"
              description={`Check that LM Studio is running at ${host}:${port} with the API server enabled.`}
            />
          ) : models.length === 0 ? (
            <EmptyState
              icon={HardDrive}
              message="No models found"
              description="Download models in LM Studio to see them here."
            />
          ) : (
            <div className="space-y-2">
              {models
                .filter(m => m.type !== 'embeddings')
                .map(model => {
                  const isLoaded = loadedInstances.some(i => i.modelId === model.id)
                  return (
                    <ModelRow
                      key={model.id}
                      model={model}
                      isLoaded={isLoaded}
                      isLoadTarget={loadMut.isPending && loadMut.variables?.modelId === model.id}
                      onLoad={() => handleLoadModel(model)}
                    />
                  )
                })}
              {models.filter(m => m.type === 'embeddings').length > 0 && (
                <>
                  <div className="pt-3 pb-1">
                    <p className="text-xs text-text-tertiary uppercase tracking-wider font-medium">Embedding Models</p>
                  </div>
                  {models.filter(m => m.type === 'embeddings').map(model => (
                    <ModelRow
                      key={model.id}
                      model={model}
                      isLoaded={false}
                      isLoadTarget={false}
                      onLoad={() => {}}
                      isEmbedding
                    />
                  ))}
                </>
              )}
            </div>
          )}

          {loadMut.isError && (
            <div className="flex items-center gap-2 p-3 bg-accent-red/10 rounded-lg mt-3">
              <AlertCircle className="w-4 h-4 text-accent-red flex-shrink-0" />
              <p className="text-xs text-accent-red">{(loadMut.error as Error).message}</p>
            </div>
          )}

          {loadMut.isSuccess && (
            <div className="flex items-center gap-2 p-3 bg-accent-green/10 rounded-lg mt-3">
              <CheckCircle className="w-4 h-4 text-accent-green flex-shrink-0" />
              <p className="text-xs text-accent-green">
                Model loaded successfully.
                {(loadMut.data as { unloaded?: string[] })?.unloaded?.length
                  ? ` Unloaded ${(loadMut.data as { unloaded: string[] }).unloaded.length} previous instance(s) first.`
                  : ''}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Load-Time Settings — Applied to LM Studio */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Layers className="w-4 h-4" />
            Load Settings
            <Badge variant="cyan">Applied to LM Studio</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-2 p-3 bg-accent-cyan/5 border border-accent-cyan/20 rounded-lg">
            <Info className="w-4 h-4 text-accent-cyan flex-shrink-0 mt-0.5" />
            <p className="text-xs text-text-secondary">
              These settings are sent to LM Studio via its REST API when you load a model.
              They take effect on the next model load — changing them does not affect an already-loaded model.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Context Length"
              type="number"
              value={contextLength}
              onChange={e => setContextLength(e.target.value)}
              placeholder="32768"
            />
            <Input
              label="Eval Batch Size"
              type="number"
              value={evalBatchSize}
              onChange={e => setEvalBatchSize(e.target.value)}
              placeholder="512"
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-text-primary">Flash Attention</p>
                <p className="text-xs text-text-tertiary">Faster inference with compatible models</p>
              </div>
              <ToggleSwitch
                label="Flash Attention"
                enabled={flashAttention}
                onToggle={() => setFlashAttention(v => !v)}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-text-primary">Offload KV Cache to GPU</p>
                <p className="text-xs text-text-tertiary">Moves key-value cache to GPU memory</p>
              </div>
              <ToggleSwitch
                label="Offload KV Cache to GPU"
                enabled={kvCacheOffloadToGpu}
                onToggle={() => setKvCacheOffloadToGpu(v => !v)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* OC-Only Settings */}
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
              They are <strong>not</strong> sent to LM Studio — the LM Studio v1 API does not support them during load.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Max Output Tokens"
              type="number"
              value={maxTokens}
              onChange={e => setMaxTokens(e.target.value)}
              placeholder="4096"
            />
          </div>

          <div className="flex flex-wrap gap-2 items-center pt-2">
            <Button variant="primary" size="sm" onClick={handleSaveSettings}>
              <Power className="w-3.5 h-3.5" />
              Save & Sync Config
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirmRemoveProvider(true)}
              title="Remove the lm-studio provider from openclaw.json and models.json"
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

      <ConfirmDialog
        open={confirmRemoveProvider}
        title="Remove lm-studio provider?"
        message="This removes the lm-studio provider and all its models from openclaw.json and models.json. Your LM Studio host is untouched — you can re-sync any model later."
        confirmLabel="Remove"
        confirmVariant="danger"
        onConfirm={handleRemoveProvider}
        onCancel={() => setConfirmRemoveProvider(false)}
      />
    </div>
  )
}

// ─── Model Row ──────────────────────────────────────────────────────────────

function ModelRow({
  model,
  isLoaded,
  isLoadTarget,
  onLoad,
  isEmbedding = false,
}: {
  model: LMSModel
  isLoaded: boolean
  isLoadTarget: boolean
  onLoad: () => void
  isEmbedding?: boolean
}) {
  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${
      isLoaded
        ? 'border-accent-cyan/30 bg-accent-cyan/5'
        : 'border-border bg-bg-tertiary hover:bg-bg-hover'
    }`}>
      <div className="flex items-center gap-3 min-w-0">
        {isLoaded ? (
          <CheckCircle className="w-4 h-4 text-accent-green flex-shrink-0" />
        ) : (
          <HardDrive className="w-4 h-4 text-text-tertiary flex-shrink-0" />
        )}
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary truncate">{model.id}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            {isLoaded && <Badge variant="green" dot>Loaded</Badge>}
            {model.arch && <Badge variant="default">{model.arch}</Badge>}
            {model.quantization && <Badge variant="purple">{model.quantization}</Badge>}
            <Badge variant="default">{(model.max_context_length / 1024).toFixed(0)}K ctx</Badge>
            {model.capabilities?.includes('tool_use') && <Badge variant="amber">Tools</Badge>}
          </div>
        </div>
      </div>
      {!isEmbedding && (
        <Button
          variant={isLoaded ? 'secondary' : 'primary'}
          size="sm"
          onClick={onLoad}
          disabled={isLoaded || isLoadTarget}
          isLoading={isLoadTarget}
          className="flex-shrink-0"
        >
          {isLoaded ? (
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
      )}
    </div>
  )
}
