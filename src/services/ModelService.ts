import gateway from './GatewayService'
import type { Model } from '@/types'

/** Gateway models.list returns configured models (with tags like default, fallback). */
interface GatewayModelRaw {
  id: string
  name?: string
  tags?: string[]
  provider?: string
  [key: string]: unknown
}

/** Fetch list of available models from gateway (models.list). */
export async function listModels(): Promise<{
  models: Model[]
  error?: { message: string; code?: string }
}> {
  try {
    const result = await gateway.request<{ models?: GatewayModelRaw[] }>('models.list', {})
    const rawList = result?.models ?? []
    const models: Model[] = rawList.map((raw) => {
      // Build full model ref: provider/id (e.g. "anthropic/claude-haiku-4-5", "lm-studio/bartowski/Qwen2.5-7B-Instruct-GGUF")
      const shortId = typeof raw.id === 'string' ? raw.id.trim() : ''
      const provider = typeof raw.provider === 'string' ? raw.provider.trim() : ''
      const fullId = provider && shortId
        ? `${provider}/${shortId}`
        : shortId
      return {
        ...raw,
        id: fullId,
        name: typeof raw.name === 'string' ? raw.name : undefined,
        tags: Array.isArray(raw.tags) ? raw.tags : undefined,
      }
    })
    return { models }
  } catch (error: unknown) {
    const serviceError = {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error ? (error as { code?: string }).code : undefined,
    }
    console.error('[ModelService] Failed to list models:', serviceError)
    return { models: [], error: serviceError }
  }
}
