/**
 * Ollama Settings Tab — orchestrates sub-components for managing a remote Ollama host.
 *
 * Settings split:
 * 1. "Applied to Ollama" — passed at runtime via options on load/chat requests
 *    (num_ctx, num_thread, num_gpu, keep_alive)
 * 2. "OpenClaw only" — persisted in OC config files
 *    (max_tokens — OC uses this for output budgeting)
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '@/components/ui'
import {
  getOllamaSettings,
  listOllamaModels,
  listOllamaRunning,
  getOllamaVersion,
  loadOllamaModel,
  unloadOllamaModel,
  saveOllamaSettings,
  pullOllamaModel,
  deleteOllamaModel,
  showOllamaModel,
  clearOllamaProvider,
  type OllamaSettings,
  type OllamaModel,
  type OllamaPullProgress,
} from '@/services/OllamaService'
import OllamaConnectionSection from './OllamaConnectionSection'
import OllamaActiveModel from './OllamaActiveModel'
import OllamaModelLibrary from './OllamaModelLibrary'
import OllamaRuntimeSettings from './OllamaRuntimeSettings'
import OllamaPullModel from './OllamaPullModel'

export default function OllamaSettingsTab() {
  const qc = useQueryClient()

  // Connection
  const [host, setHost] = useState('192.168.1.10')
  const [port, setPort] = useState('11434')

  // Runtime settings (applied on load)
  const [contextLength, setContextLength] = useState('100000')
  const [numThread, setNumThread] = useState('16')
  const [numGpu, setNumGpu] = useState('99')
  const [keepAlive, setKeepAlive] = useState('30m')

  // OC-only settings
  const [maxTokens, setMaxTokens] = useState('16000')

  // Model currently synced to OpenClaw config (survives across reloads)
  const [syncedModelId, setSyncedModelId] = useState<string | null>(null)

  // UI state
  const [saveMsg, setSaveMsg] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadSuccess, setLoadSuccess] = useState<string | null>(null)
  const [deletingModel, setDeletingModel] = useState<string | null>(null)
  const [syncingModel, setSyncingModel] = useState<string | null>(null)
  // Model pending a delete confirmation (null when dialog is closed)
  const [confirmDelete, setConfirmDelete] = useState<OllamaModel | null>(null)
  // True when user clicks Remove from OpenClaw (opens confirm dialog)
  const [confirmRemoveProvider, setConfirmRemoveProvider] = useState(false)

  // Pull state
  const [isPulling, setIsPulling] = useState(false)
  const [pullingModelId, setPullingModelId] = useState<string | null>(null)
  const [pullProgress, setPullProgress] = useState<OllamaPullProgress | null>(null)
  const pullAbortRef = useRef<AbortController | null>(null)
  const [pullError, setPullError] = useState<string | null>(null)
  const [pullSuccess, setPullSuccess] = useState(false)

  const portNum = parseInt(port, 10) || 11434

  // Load saved settings on mount
  useEffect(() => {
    getOllamaSettings()
      .then((s: OllamaSettings) => {
        setHost(s.host)
        setPort(String(s.port))
        setContextLength(String(s.contextLength))
        setMaxTokens(String(s.maxTokens))
        setNumThread(String(s.numThread))
        setNumGpu(String(s.numGpu))
        setKeepAlive(s.keepAlive)
        setSyncedModelId(s.activeModelId)
      })
      .catch(() => {})
  }, [])

  // Re-fetch synced model whenever invalidated after a load/sync
  const settingsQ = useQuery({
    queryKey: ['ollama-settings'],
    queryFn: getOllamaSettings,
  })
  useEffect(() => {
    if (settingsQ.data) setSyncedModelId(settingsQ.data.activeModelId)
  }, [settingsQ.data])

  // Fetch installed models
  const modelsQ = useQuery({
    queryKey: ['ollama-models', host, port],
    queryFn: () => listOllamaModels(host, portNum),
    enabled: !!host && !!port,
    refetchInterval: 15_000,
    retry: 1,
  })

  // Fetch running models
  const runningQ = useQuery({
    queryKey: ['ollama-running', host, port],
    queryFn: () => listOllamaRunning(host, portNum),
    enabled: !!host && !!port,
    refetchInterval: 15_000,
    retry: 1,
  })

  // Fetch version
  const versionQ = useQuery({
    queryKey: ['ollama-version', host, port],
    queryFn: () => getOllamaVersion(host, portNum),
    enabled: !!host && !!port,
    retry: 1,
  })

  const models: OllamaModel[] = modelsQ.data?.models ?? []
  const runningModels = runningQ.data?.models ?? []
  const isConnected = modelsQ.isSuccess && !modelsQ.isError
  const version = versionQ.data?.version ?? null
  const activeModel = runningModels[0] ?? null

  // Load model mutation
  const loadMut = useMutation({
    mutationFn: loadOllamaModel,
    onSuccess: (data) => {
      setLoadError(null)
      const msg = data.unloaded?.length
        ? `Model loaded. Unloaded ${data.unloaded.length} previous model(s) first.`
        : 'Model loaded successfully.'
      setLoadSuccess(msg)
      setTimeout(() => setLoadSuccess(null), 4000)
      qc.invalidateQueries({ queryKey: ['ollama-models'] })
      qc.invalidateQueries({ queryKey: ['ollama-running'] })
      qc.invalidateQueries({ queryKey: ['ollama-settings'] })
      qc.invalidateQueries({ queryKey: ['models'] })
    },
    onError: (err: Error) => {
      setLoadSuccess(null)
      setLoadError(err.message)
      setTimeout(() => setLoadError(null), 5000)
    },
  })

  // Unload mutation — always clears OC sync too, so the Active card disappears
  // for cloud models (which can't be "unloaded" locally).
  const unloadMut = useMutation({
    mutationFn: unloadOllamaModel,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ollama-running'] })
      qc.invalidateQueries({ queryKey: ['ollama-settings'] })
      qc.invalidateQueries({ queryKey: ['models'] })
    },
  })

  const handleLoadModel = useCallback((model: OllamaModel) => {
    setLoadError(null)
    setLoadSuccess(null)
    loadMut.mutate({
      host,
      port: portNum,
      model: model.name,
      name: model.name,
      contextLength: parseInt(contextLength, 10) || 100000,
      maxTokens: parseInt(maxTokens, 10) || 16000,
      numThread: parseInt(numThread, 10) || 16,
      numGpu: parseInt(numGpu, 10) || 99,
      keepAlive,
    })
  }, [host, portNum, contextLength, maxTokens, numThread, numGpu, keepAlive, loadMut])

  const handleUnload = useCallback(() => {
    // Unload whichever model is currently active — running locally OR synced to OC.
    const target = activeModel?.name || syncedModelId
    if (!target) return
    unloadMut.mutate({ host, port: portNum, model: target, clearSync: true })
  }, [host, portNum, activeModel, syncedModelId, unloadMut])

  const handleInspect = useCallback(async (model: OllamaModel) => {
    try {
      const details = await showOllamaModel({ host, port: portNum, model: model.name })
      // For now, log to console — a modal can be added later
      console.info('[Ollama] Model details:', model.name, details)
    } catch (err) {
      console.error('[Ollama] Failed to inspect model:', err)
    }
  }, [host, portNum])

  const handleSync = useCallback(async (model: OllamaModel) => {
    setSyncingModel(model.name)
    try {
      await saveOllamaSettings({
        host,
        port: portNum,
        modelId: model.name,
        name: model.name,
        contextLength: parseInt(contextLength, 10) || 100000,
        maxTokens: parseInt(maxTokens, 10) || 16000,
      })
      qc.invalidateQueries({ queryKey: ['models'] })
      qc.invalidateQueries({ queryKey: ['ollama-settings'] })
    } catch (err) {
      console.error('[Ollama] Sync failed:', err)
    } finally {
      setSyncingModel(null)
    }
  }, [host, portNum, contextLength, maxTokens, qc])

  // Open the confirm dialog; actual delete runs in confirmDeleteNow.
  const handleDelete = useCallback((model: OllamaModel) => {
    setConfirmDelete(model)
  }, [])

  const confirmDeleteNow = useCallback(async () => {
    const model = confirmDelete
    if (!model) return
    setConfirmDelete(null)
    setDeletingModel(model.name)
    try {
      await deleteOllamaModel({ host, port: portNum, model: model.name })
      qc.invalidateQueries({ queryKey: ['ollama-models'] })
    } catch (err) {
      console.error('[Ollama] Delete failed:', err)
    } finally {
      setDeletingModel(null)
    }
  }, [confirmDelete, host, portNum, qc])

  const handlePull = useCallback(async (modelId: string) => {
    const controller = new AbortController()
    pullAbortRef.current = controller

    setIsPulling(true)
    setPullingModelId(modelId)
    setPullProgress(null)
    setPullError(null)
    setPullSuccess(false)
    try {
      await pullOllamaModel(
        { host, port: portNum, model: modelId },
        (progress) => setPullProgress(progress),
        controller.signal
      )
      setPullSuccess(true)
      qc.invalidateQueries({ queryKey: ['ollama-models'] })
    } catch (err) {
      const e = err as Error & { cancelled?: boolean }
      if (e.cancelled) {
        setPullError('Pull cancelled. Partial download files remain on the Ollama host and will resume if you pull this model again.')
      } else {
        setPullError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setIsPulling(false)
      setPullingModelId(null)
      pullAbortRef.current = null
    }
  }, [host, portNum, qc])

  const handleCancelPull = useCallback(() => {
    pullAbortRef.current?.abort()
  }, [])

  const handleSaveSettings = useCallback(async () => {
    // Prefer the currently running model; fall back to the first installed model
    // so operators can sync config for cloud models (which never appear in /api/ps).
    const targetModel = activeModel?.name || models[0]?.name
    if (!targetModel) {
      setSaveMsg('No models available to sync')
      setTimeout(() => setSaveMsg(null), 2500)
      return
    }
    try {
      await saveOllamaSettings({
        host,
        port: portNum,
        modelId: targetModel,
        name: targetModel,
        contextLength: parseInt(contextLength, 10) || 100000,
        maxTokens: parseInt(maxTokens, 10) || 16000,
      })
      setSaveMsg(`Synced ${targetModel} to OpenClaw config`)
      qc.invalidateQueries({ queryKey: ['models'] })
      qc.invalidateQueries({ queryKey: ['ollama-settings'] })
      setTimeout(() => setSaveMsg(null), 2500)
    } catch {
      setSaveMsg('Failed to save')
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }, [host, portNum, contextLength, maxTokens, activeModel, models, qc])

  const handleRefresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['ollama-models'] })
    qc.invalidateQueries({ queryKey: ['ollama-running'] })
    qc.invalidateQueries({ queryKey: ['ollama-version'] })
  }, [qc])

  const handleRemoveProvider = useCallback(async () => {
    setConfirmRemoveProvider(false)
    try {
      await clearOllamaProvider()
      setSaveMsg('Removed ollama provider from OpenClaw')
      qc.invalidateQueries({ queryKey: ['ollama-settings'] })
      qc.invalidateQueries({ queryKey: ['models'] })
      setTimeout(() => setSaveMsg(null), 2500)
    } catch {
      setSaveMsg('Failed to remove provider')
      setTimeout(() => setSaveMsg(null), 2500)
    }
  }, [qc])

  return (
    <div className="space-y-6 max-w-3xl">
      <OllamaConnectionSection
        host={host}
        port={port}
        isConnected={isConnected}
        isLoading={modelsQ.isLoading}
        isFetching={modelsQ.isFetching}
        modelCount={models.length}
        runningCount={runningModels.length}
        version={version}
        onHostChange={setHost}
        onPortChange={setPort}
        onRefresh={handleRefresh}
      />

      <OllamaActiveModel
        activeModel={activeModel}
        syncedModelId={syncedModelId}
        runtimeSummary={{
          contextLength,
          keepAlive,
          numThread,
          numGpu,
        }}
        isUnloading={unloadMut.isPending}
        onUnload={handleUnload}
      />

      <OllamaModelLibrary
        models={models}
        runningModels={runningModels}
        syncedModelId={syncedModelId}
        isLoading={modelsQ.isLoading}
        isError={modelsQ.isError}
        host={host}
        port={port}
        loadingModel={loadMut.isPending ? (loadMut.variables?.model ?? null) : null}
        deletingModel={deletingModel}
        syncingModel={syncingModel}
        onLoad={handleLoadModel}
        onInspect={handleInspect}
        onSync={handleSync}
        onDelete={handleDelete}
        loadError={loadError}
        loadSuccess={loadSuccess}
      />

      <OllamaRuntimeSettings
        contextLength={contextLength}
        maxTokens={maxTokens}
        numThread={numThread}
        numGpu={numGpu}
        keepAlive={keepAlive}
        isCloudActive={/-cloud$/i.test(activeModel?.name || syncedModelId || '')}
        hasProvider={syncedModelId != null}
        onRemoveProvider={() => setConfirmRemoveProvider(true)}
        onContextLengthChange={setContextLength}
        onMaxTokensChange={setMaxTokens}
        onNumThreadChange={setNumThread}
        onNumGpuChange={setNumGpu}
        onKeepAliveChange={setKeepAlive}
        onSaveSettings={handleSaveSettings}
        saveMsg={saveMsg}
      />

      <OllamaPullModel
        isPulling={isPulling}
        pullProgress={pullProgress}
        pullError={pullError}
        pullSuccess={pullSuccess}
        pullingModel={pullingModelId}
        host={host}
        port={portNum}
        onPull={handlePull}
        onCancel={handleCancelPull}
      />

      <ConfirmDialog
        open={confirmDelete != null}
        title="Delete model?"
        message={
          confirmDelete
            ? `Delete "${confirmDelete.name}" from the Ollama host? This removes the model from disk on ${host}:${port} and cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={confirmDeleteNow}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        open={confirmRemoveProvider}
        title="Remove ollama provider?"
        message="This removes the ollama provider and all its models from openclaw.json and models.json. Your Ollama host is untouched — you can re-sync any model later."
        confirmLabel="Remove"
        confirmVariant="danger"
        onConfirm={handleRemoveProvider}
        onCancel={() => setConfirmRemoveProvider(false)}
      />
    </div>
  )
}
