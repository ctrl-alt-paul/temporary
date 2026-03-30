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
    console.log('[ModelService] DEBUG raw models.list response:', JSON.stringify(result, null, 2))
    const rawList = result?.models ?? []
    const models: Model[] = rawList.map((raw) => {
      // Combine provider + short id into a full model id (e.g. "anthropic/claude-haiku-4-5")
      const shortId = typeof raw.id === 'string' ? raw.id.trim() : ''
      const provider = typeof raw.provider === 'string' ? raw.provider.trim() : ''
      const fullId = provider && shortId ? `${provider}/${shortId}` : shortId
      return {
        id: fullId,
        name: typeof raw.name === 'string' ? raw.name : undefined,
        tags: Array.isArray(raw.tags) ? raw.tags : undefined,
        ...raw,
      }
    })
    return { models }
  } catch (error: any) {
    const serviceError = {
      message: error?.message || 'Failed to list models',
      code: error?.code,
    }
    console.error('[ModelService] Failed to list models:', serviceError)
    return { models: [], error: serviceError }
  }
}
