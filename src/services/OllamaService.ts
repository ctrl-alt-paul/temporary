/**
 * Ollama management API client.
 * Talks to PS backend routes at /api/ollama/*.
 */

const API = '/api/ollama'

async function handleRes<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText)
  return data as T
}

// ─── Types ──────────────────────────────────────────────────────────────────

/** An installed model from GET /api/tags. */
export type OllamaModel = {
  name: string
  model: string
  size: number
  digest: string
  modified_at: string
  family?: string
  families?: string[]
  parameter_size?: string
  quantization_level?: string
  format?: string
}

/** A running model from GET /api/ps. */
export type OllamaRunningModel = {
  name: string
  model: string
  size: number
  digest: string
  size_vram?: number
  expires_at?: string
}

/** PS-managed Ollama settings. */
export type OllamaSettings = {
  host: string
  port: number
  /** Model currently synced to OpenClaw config (may be null). */
  activeModelId: string | null
  activeModelName: string | null
  contextLength: number
  maxTokens: number
  numThread: number
  numGpu: number
  keepAlive: string
}

/** Result from POST /api/ollama/show. */
export type OllamaShowResult = {
  modelfile?: string
  parameters?: string
  template?: string
  details?: Record<string, unknown>
  model_info?: Record<string, unknown>
}

/** Result from POST /api/ollama/load. */
export type OllamaLoadResult = {
  ok: boolean
  loadResult: object
  unloaded: string[]
  runningModels: OllamaRunningModel[]
  synced: { modelEntry: object; baseUrl: string }
}

/** Pull progress event from streaming pull. */
export type OllamaPullProgress = {
  status: string
  digest?: string
  total?: number
  completed?: number
  error?: string
}

/** A variant/tag of a catalog model. */
export type OllamaCatalogVariant = {
  tag: string
  fullName: string
  size: string | null
}

/** A catalog entry from ollama.com/library. */
export type OllamaCatalogEntry = {
  name: string
  description: string
  capabilities: string[]
  variants: OllamaCatalogVariant[]
}

/** Capability lookup result for a model. */
export type OllamaCapabilities = {
  model: string
  capabilities: string[]
  /** 'show' = authoritative from pulled model; 'catalog' = scraped from ollama.com */
  source: 'show' | 'catalog'
}

// ─── API Calls ──────────────────────────────────────────────────────────────

/** Get saved Ollama settings from PS backend. */
export async function getOllamaSettings(): Promise<OllamaSettings> {
  const res = await fetch(`${API}/settings`)
  return handleRes(res)
}

/** Save OC-only settings (config sync without touching Ollama). */
export async function saveOllamaSettings(params: {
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

/** List installed models. */
export async function listOllamaModels(
  host: string,
  port: number
): Promise<{ models: OllamaModel[] }> {
  const res = await fetch(`${API}/models?host=${encodeURIComponent(host)}&port=${port}`)
  return handleRes(res)
}

/** List running models. */
export async function listOllamaRunning(
  host: string,
  port: number
): Promise<{ models: OllamaRunningModel[] }> {
  const res = await fetch(`${API}/running?host=${encodeURIComponent(host)}&port=${port}`)
  return handleRes(res)
}

/** Get Ollama version. */
export async function getOllamaVersion(
  host: string,
  port: number
): Promise<{ version: string }> {
  const res = await fetch(`${API}/version?host=${encodeURIComponent(host)}&port=${port}`)
  return handleRes(res)
}

/** Show model details. */
export async function showOllamaModel(params: {
  host: string
  port: number
  model: string
}): Promise<OllamaShowResult> {
  const res = await fetch(`${API}/show`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}

/** Load model exclusively (unloads others first, syncs to OC config). */
export async function loadOllamaModel(params: {
  host: string
  port: number
  model: string
  name?: string
  contextLength: number
  maxTokens: number
  numThread: number
  numGpu: number
  keepAlive: string
}): Promise<OllamaLoadResult> {
  const res = await fetch(`${API}/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}

/**
 * Unload a specific model.
 * Set clearSync=true to also remove the model from OpenClaw config
 * (required for cloud models, since they can't be "unloaded" locally).
 */
export async function unloadOllamaModel(params: {
  host: string
  port: number
  model: string
  clearSync?: boolean
}): Promise<{ ok: boolean; isCloud: boolean; cleared: boolean }> {
  const res = await fetch(`${API}/unload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}

/**
 * Pull a model with streaming progress.
 * Yields progress events via callback, returns final status.
 * Pass an AbortSignal to allow the caller to cancel the pull — closing the
 * HTTP stream propagates through PS to Ollama, which stops the download.
 */
export async function pullOllamaModel(
  params: { host: string; port: number; model: string },
  onProgress?: (progress: OllamaPullProgress) => void,
  signal?: AbortSignal
): Promise<{ ok: boolean }> {
  const res = await fetch(`${API}/pull`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(onProgress ? { Accept: 'text/event-stream' } : {}),
    },
    body: JSON.stringify(params),
    signal,
  })

  if (!onProgress) {
    return handleRes(res)
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || res.statusText)
  }

  const reader = res.body?.getReader()
  if (!reader) throw new Error('No response body')

  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.replace(/^data: /, '').trim()
        if (!trimmed || trimmed === '[DONE]') continue
        try {
          onProgress(JSON.parse(trimmed))
        } catch { /* skip malformed */ }
      }
    }
  } catch (err) {
    // AbortError is expected when user cancels — rethrow with a clearer name
    if ((err as Error).name === 'AbortError') {
      const cancelled = new Error('Pull cancelled')
      ;(cancelled as Error & { cancelled?: boolean }).cancelled = true
      throw cancelled
    }
    throw err
  }

  return { ok: true }
}

/** Remove the ollama provider entirely from OpenClaw config files. */
export async function clearOllamaProvider(): Promise<{ ok: boolean; cleared: boolean }> {
  const res = await fetch(`${API}/clear-provider`, { method: 'POST' })
  return handleRes(res)
}

/**
 * Look up a model's capabilities (tools, vision, thinking, etc.).
 * Uses live /api/show if host+port given (authoritative for pulled models),
 * otherwise scrapes ollama.com library page.
 */
export async function getOllamaCapabilities(
  model: string,
  host?: string,
  port?: number
): Promise<OllamaCapabilities> {
  const params = new URLSearchParams({ model })
  if (host && port) {
    params.set('host', host)
    params.set('port', String(port))
  }
  const res = await fetch(`${API}/capabilities?${params.toString()}`)
  return handleRes(res)
}

/** Search the Ollama model catalog (scraped from ollama.com). */
export async function searchOllamaCatalog(
  query: string
): Promise<{ results: OllamaCatalogEntry[] }> {
  const res = await fetch(`${API}/catalog?q=${encodeURIComponent(query)}`)
  return handleRes(res)
}

/** Delete a model. */
export async function deleteOllamaModel(params: {
  host: string
  port: number
  model: string
}): Promise<{ ok: boolean }> {
  const res = await fetch(`${API}/model`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  })
  return handleRes(res)
}
