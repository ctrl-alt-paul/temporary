export type ModelProviderBucket = 'anthropic' | 'codex' | 'minimax' | 'other'

const MODEL_PROVIDER_TEXT_CLASS: Record<ModelProviderBucket, string> = {
  anthropic: 'text-accent-green',
  codex: 'text-accent-amber',
  minimax: 'text-accent-purple',
  other: 'text-accent-blue',
}

function normalizePart(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function getIdPrefix(modelId: string): string {
  const normalized = normalizePart(modelId)
  if (!normalized) return ''
  const slashIndex = normalized.indexOf('/')
  return slashIndex >= 0 ? normalized.slice(0, slashIndex) : normalized
}

export function getModelProviderBucket(modelId: string, provider?: unknown, name?: unknown): ModelProviderBucket {
  const normalizedProvider = normalizePart(provider)
  const normalizedName = normalizePart(name)
  const normalizedId = normalizePart(modelId)
  const idPrefix = getIdPrefix(modelId)
  const candidates = [normalizedProvider, idPrefix, normalizedId, normalizedName].filter(Boolean)

  if (candidates.some(part => part.includes('anthropic'))) return 'anthropic'
  if (candidates.some(part => part.includes('minimax'))) return 'minimax'
  if (candidates.some(part => part.includes('openai') || part.includes('codex'))) return 'codex'
  if (/^(gpt|o[1-4]|codex|chatgpt)(-|$)/.test(idPrefix) || /^(gpt|o[1-4]|codex|chatgpt)(-|$)/.test(normalizedId)) {
    return 'codex'
  }

  return 'other'
}

export function getModelProviderTextClass(modelId: string, provider?: unknown, name?: unknown): string {
  return MODEL_PROVIDER_TEXT_CLASS[getModelProviderBucket(modelId, provider, name)]
}
