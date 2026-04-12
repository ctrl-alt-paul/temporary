/**
 * @module server/services/modelRegistryService
 * CLI engine model registry — Claude Code aliases, Cursor model list, dynamic fetching.
 * Extracted from cliEngineService.js (R33).
 */
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)

// ─── Claude Code Models ────────────────────────────────────────────────────

export const CLAUDE_CODE_MODELS = [
  { id: 'opus', label: 'Opus 4.6' },
  { id: 'sonnet', label: 'Sonnet 4.6' },
  { id: 'haiku', label: 'Haiku 4.5' },
]

// ─── Cursor Models (static fallback) ───────────────────────────────────────

export const CURSOR_MODELS_FALLBACK = [
  // ── Cursor native ──
  { id: 'auto', label: 'Auto', group: 'Cursor' },
  { id: 'composer-2-fast', label: 'Composer 2 Fast', group: 'Cursor' },
  { id: 'composer-2', label: 'Composer 2', group: 'Cursor' },
  { id: 'composer-1.5', label: 'Composer 1.5', group: 'Cursor' },
  // ── Claude ──
  { id: 'claude-4.6-opus-high-thinking', label: 'Opus 4.6 1M Thinking', group: 'Claude' },
  { id: 'claude-4.6-opus-high', label: 'Opus 4.6 1M', group: 'Claude' },
  { id: 'claude-4.6-opus-max', label: 'Opus 4.6 1M Max', group: 'Claude' },
  { id: 'claude-4.6-opus-max-thinking', label: 'Opus 4.6 1M Max Thinking', group: 'Claude' },
  { id: 'claude-4.6-sonnet-medium', label: 'Sonnet 4.6 1M', group: 'Claude' },
  { id: 'claude-4.6-sonnet-medium-thinking', label: 'Sonnet 4.6 1M Thinking', group: 'Claude' },
  { id: 'claude-4.5-opus-high', label: 'Opus 4.5', group: 'Claude' },
  { id: 'claude-4.5-opus-high-thinking', label: 'Opus 4.5 Thinking', group: 'Claude' },
  { id: 'claude-4.5-sonnet', label: 'Sonnet 4.5 1M', group: 'Claude' },
  { id: 'claude-4.5-sonnet-thinking', label: 'Sonnet 4.5 1M Thinking', group: 'Claude' },
  { id: 'claude-4-sonnet', label: 'Sonnet 4', group: 'Claude' },
  { id: 'claude-4-sonnet-1m', label: 'Sonnet 4 1M', group: 'Claude' },
  { id: 'claude-4-sonnet-thinking', label: 'Sonnet 4 Thinking', group: 'Claude' },
  { id: 'claude-4-sonnet-1m-thinking', label: 'Sonnet 4 1M Thinking', group: 'Claude' },
  // ── GPT ──
  { id: 'gpt-5.4-medium', label: 'GPT-5.4 1M', group: 'GPT' },
  { id: 'gpt-5.4-medium-fast', label: 'GPT-5.4 Fast', group: 'GPT' },
  { id: 'gpt-5.4-high', label: 'GPT-5.4 1M High', group: 'GPT' },
  { id: 'gpt-5.4-high-fast', label: 'GPT-5.4 High Fast', group: 'GPT' },
  { id: 'gpt-5.4-xhigh', label: 'GPT-5.4 1M Extra High', group: 'GPT' },
  { id: 'gpt-5.4-xhigh-fast', label: 'GPT-5.4 Extra High Fast', group: 'GPT' },
  { id: 'gpt-5.4-low', label: 'GPT-5.4 1M Low', group: 'GPT' },
  { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', group: 'GPT' },
  { id: 'gpt-5.3-codex-high', label: 'GPT-5.3 Codex High', group: 'GPT' },
  { id: 'gpt-5.3-codex-fast', label: 'GPT-5.3 Codex Fast', group: 'GPT' },
  { id: 'gpt-5.2', label: 'GPT-5.2', group: 'GPT' },
  { id: 'gpt-5.2-high', label: 'GPT-5.2 High', group: 'GPT' },
  { id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', group: 'GPT' },
  { id: 'gpt-5.2-codex-high', label: 'GPT-5.2 Codex High', group: 'GPT' },
  { id: 'gpt-5.1', label: 'GPT-5.1', group: 'GPT' },
  { id: 'gpt-5.1-high', label: 'GPT-5.1 High', group: 'GPT' },
  { id: 'gpt-5-mini', label: 'GPT-5 Mini', group: 'GPT' },
  // ── GPT Mini/Nano ──
  { id: 'gpt-5.4-mini-medium', label: 'GPT-5.4 Mini', group: 'GPT Mini' },
  { id: 'gpt-5.4-mini-high', label: 'GPT-5.4 Mini High', group: 'GPT Mini' },
  { id: 'gpt-5.4-nano-medium', label: 'GPT-5.4 Nano', group: 'GPT Mini' },
  { id: 'gpt-5.4-nano-high', label: 'GPT-5.4 Nano High', group: 'GPT Mini' },
  // ── Other ──
  { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro', group: 'Other' },
  { id: 'gemini-3-flash', label: 'Gemini 3 Flash', group: 'Other' },
  { id: 'grok-4-20', label: 'Grok 4.20', group: 'Other' },
  { id: 'grok-4-20-thinking', label: 'Grok 4.20 Thinking', group: 'Other' },
  { id: 'kimi-k2.5', label: 'Kimi K2.5', group: 'Other' },
  { id: 'minimax-m2.7', label: 'MiniMax M2.7', group: 'Other' },
  { id: 'minimax-hailuo-02', label: 'MiniMax Hailuo 02', group: 'Other' },
]

// ─── Codex Models ─────────────────────────────────────────────────────────

export const CODEX_MODELS = [
  { id: 'gpt-5.4', label: 'GPT-5.4' },
  { id: 'gpt-5.4-mini', label: 'GPT-5.4 Mini' },
  { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' },
  { id: 'gpt-5.3-codex-spark', label: 'GPT-5.3 Codex Spark' },
  { id: 'gpt-5.2', label: 'GPT-5.2' },
]

// Cached cursor models (populated by fetchCursorModels)
let _cachedCursorModels = null
let _cursorModelsFetchedAt = 0
const CURSOR_CACHE_TTL_MS = 3600_000  // 1 hour

export const ENGINE_MODELS = {
  'openclaw': [],  // Uses gateway models — fetched separately via models.list
  get 'claude-code'() { return CLAUDE_CODE_MODELS },
  get 'codex'() { return CODEX_MODELS },
  get 'cursor'() { return _cachedCursorModels || CURSOR_MODELS_FALLBACK },
}

/**
 * Fetch live Cursor model list via `agent --list-models`.
 * Returns parsed models array. Caches for 1 hour.
 */
export async function fetchCursorModels() {
  if (_cachedCursorModels && Date.now() - _cursorModelsFetchedAt < CURSOR_CACHE_TTL_MS) {
    return _cachedCursorModels
  }

  try {
    const { stdout } = await execAsync('agent --list-models 2>&1', { timeout: 15_000 })
    const models = []
    const lines = stdout.split('\n')

    for (const line of lines) {
      // Format: "model-id - Label  (optional info)"
      const match = line.match(/^([a-z0-9][\w.-]+)\s+-\s+(.+)$/i)
      if (!match) continue

      const id = match[1].trim()
      let label = match[2].trim()
      // Strip trailing metadata like "(current, default)"
      label = label.replace(/\s*\(.*?\)\s*$/, '').trim()

      // Assign group based on id prefix
      let group = 'Other'
      if (id.startsWith('composer') || id === 'auto') group = 'Cursor'
      else if (id.startsWith('claude')) group = 'Claude'
      else if (id.startsWith('gpt-5.4-mini') || id.startsWith('gpt-5.4-nano')) group = 'GPT Mini'
      else if (id.startsWith('gpt')) group = 'GPT'
      else if (id.startsWith('gemini')) group = 'Other'
      else if (id.startsWith('minimax')) group = 'Other'
      else if (id.startsWith('grok')) group = 'Other'

      models.push({ id, label, group })
    }

    if (models.length > 0) {
      _cachedCursorModels = models
      _cursorModelsFetchedAt = Date.now()
      return models
    }
  } catch (err) {
    console.warn('[CliEngine] Failed to fetch Cursor models:', err.message)
  }

  return CURSOR_MODELS_FALLBACK
}
