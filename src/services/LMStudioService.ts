/**
 * LM Studio management API client.
 * Talks to PS backend routes at /api/lm-studio/*.
 */

const API = '/api/lm-studio'

async function handleRes<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText)
  return data as T
}

// ─── Types ──────────────────────────────────────────────────────────────────

/** A loaded instance within a model entry (from LMS v1 API). */
export interface LMSLoadedInstance {
  instanceId: string
  modelId: string
  config: Record<string, unknown>
}

/** A model entry from GET /api/v1/models. */
export interface LMSModel {
  id: string
  object?: string
  type: string
  max_context_length: number
  arch?: string
  quantization?: string
  publisher?: string
  capabilities?: string[]
  /** Loaded instances attached to this model (populated by v1 API). */
  loaded_instances?: Array<{
    instance_id: string
    config?: Record<string, unknown>
  }>
}

/** Settings stored/derived from OC config. */
export interface LMSSettings {
  host: string
  port: number
  /** Synced to OC config and sent to LMS during load. */
  contextLength: number
  /** Synced to OC config only — LMS v1 REST API does not accept this during load. */
  maxTokens: number
  /** Sent to LMS during load via eval_batch_size. */
  evalBatchSize: number
  /** Sent to LMS during load via flash_attention. */
  flashAttention: boolean
  /** Sent to LMS during load via offload_kv_cache_to_gpu. */
  kvCacheOffloadToGpu: boolean
}

export interface LoadResult {
  ok: boolean
  loadResult: object
  unloaded: string[]
  alreadyLoaded: boolean
  loadedInstances: LMSLoadedInstance[]
  synced: { modelEntry: object; baseUrl: string }
}

// ─── API Calls ──────────────────────────────────────────────────────────────

export async function getLmStudioSettings(): Promise<LMSSettings> {
  const res = await fetch(`${API}/settings`)
  return handleRes(res)
}

export async function listLmsModels(host: string, port: number): Promise<{ models: LMSModel[], loadedInstances: LMSLoadedInstance[] }> {
  const res = await fetch(`${API}/models?host=${encodeURIComponent(host)}&port=${port}`)
  return handleRes(res)
}

export async function loadLmsModel(params: {
  host: string
  port: number
  modelId: string
  name: string
  contextLength: number
  maxTokens: number
  evalBatchSize: number
  flashAttention: boolean
  kvCacheOffloadToGpu: boolean
}): Promise<LoadResult> {
  const res = await fetch(`${API}/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}

export async function clearLmStudioProvider(): Promise<{ ok: boolean; cleared: boolean }> {
  const res = await fetch(`${API}/clear-provider`, { method: 'POST' })
  return handleRes(res)
}

export async function saveLmsSettings(params: {
  host: string
  port: number
  modelId?: string
  name?: string
  contextLength?: number
  maxTokens?: number
}): Promise<{ ok: boolean }> {
  const res = await fetch(`${API}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}
