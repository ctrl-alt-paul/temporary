/**
 * Gateway HTTP Client — two endpoints:
 *
 * 1. sendAndStream() — /v1/responses SSE (single-turn, used by task runner, scans)
 * 2. chatCompletion() — /v1/chat/completions (multi-turn conversations, used by validation)
 *
 * Reads gateway URL + token from app_state on every call (stateless, picks up Settings changes).
 */
import { getAppState } from '../configStore.js'

// ─── /v1/responses (single-turn, SSE, real token usage) ─────────────────────

/**
 * Send a prompt and stream the SSE response via /v1/responses.
 * Best for single-turn calls where token tracking matters.
 * @param {string} sessionKey - OC session key
 * @param {string} prompt - String prompt
 * @param {object} options
 * @param {string} [options.model] - Model override (x-openclaw-model header)
 * @param {AbortSignal} [options.signal] - AbortController signal for cancellation
 * @param {function} [options.onDelta] - Called with each text delta: (text: string) => void
 * @returns {Promise<{ text: string, usage: { prompt_tokens: number, completion_tokens: number }, error: string|null }>}
 */
export async function sendAndStream(sessionKey, prompt, options = {}) {
  const { model, signal, onDelta } = options
  const config = getGatewayConfig()
  if (!config.gatewayUrl || !config.token) {
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: 'Gateway URL or token not configured. Check Settings.' }
  }

  const url = `${config.gatewayUrl}/v1/responses`
  const headers = {
    'Authorization': `Bearer ${config.token}`,
    'Content-Type': 'application/json',
    'x-openclaw-session-key': sessionKey,
  }
  if (model) headers['x-openclaw-model'] = model

  console.log(`[gateway] sendAndStream session=${sessionKey} model=${model || 'default'} prompt=${(typeof prompt === 'string' ? prompt : '').slice(0, 100)}...`)

  const body = JSON.stringify({
    model: 'openclaw/main',
    stream: true,
    input: prompt,
    max_output_tokens: 8192,
  })

  let response
  try {
    response = await fetch(url, { method: 'POST', headers, body, signal })
  } catch (err) {
    if (err.name === 'AbortError') return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: 'Aborted' }
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: `Gateway connection failed: ${err.message}` }
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '')
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: `Gateway HTTP ${response.status}: ${errBody.slice(0, 200)}` }
  }

  // Parse SSE stream (Responses API format)
  let accumulated = ''
  let usage = { prompt_tokens: 0, completion_tokens: 0 }
  let deltaChars = 0  // fallback for providers that omit response.completed usage
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      // Process complete SSE lines
      const lines = buffer.split('\n')
      buffer = lines.pop() || '' // Keep incomplete line in buffer

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const data = line.slice(6).trim()
        if (data === '[DONE]') continue

        try {
          const event = JSON.parse(data)

          // Text delta — accumulate
          if (event.type === 'response.output_text.delta' && event.delta) {
            accumulated += event.delta
            deltaChars += event.delta.length
            if (onDelta) onDelta(event.delta)
          }

          // Response completed — extract real usage
          if (event.type === 'response.completed' && event.response?.usage) {
            const u = event.response.usage
            usage = {
              prompt_tokens: u.input_tokens || 0,
              completion_tokens: u.output_tokens || 0,
            }
          }
        } catch {
          // Malformed JSON line — skip
        }
      }
    }
  } catch (err) {
    if (err.name === 'AbortError') return { text: accumulated, usage, error: 'Aborted' }
    return { text: accumulated, usage, error: `Stream error: ${err.message}` }
  }

  // Fallback: if provider didn't emit usage (e.g. LM Studio), estimate from delta chars.
  // ~4 chars/token is a rough approximation — good enough for cost=0 local models.
  if (usage.completion_tokens === 0 && deltaChars > 0) {
    usage.completion_tokens = Math.ceil(deltaChars / 4)
  }

  console.log(`[gateway] Response session=${sessionKey} tokens_in=${usage.prompt_tokens} tokens_out=${usage.completion_tokens} text_len=${accumulated.length}`)

  return { text: accumulated, usage, error: null }
}

// ─── /v1/chat/completions (multi-turn, real conversation history) ───────────

/**
 * Send a multi-turn conversation via /v1/chat/completions.
 * Messages array is passed directly to the provider — no gateway history collapsing.
 * Use this for programmatic multi-turn workflows (validation, analysis).
 *
 * @param {string} sessionKey - OC session key (for session tracking/labelling)
 * @param {Array<{role: string, content: string}>} messages - Standard chat messages array
 * @param {object} options
 * @param {string} [options.model] - Model override (x-openclaw-model header)
 * @param {number} [options.maxTokens] - Max output tokens (default 8192)
 * @returns {Promise<{ text: string, usage: { prompt_tokens: number, completion_tokens: number }, error: string|null }>}
 */
export async function chatCompletion(sessionKey, messages, options = {}) {
  const { model, maxTokens = 8192 } = options
  const config = getGatewayConfig()
  if (!config.gatewayUrl || !config.token) {
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: 'Gateway URL or token not configured. Check Settings.' }
  }

  const url = `${config.gatewayUrl}/v1/chat/completions`
  const headers = {
    'Authorization': `Bearer ${config.token}`,
    'Content-Type': 'application/json',
    'x-openclaw-session-key': sessionKey,
  }
  if (model) headers['x-openclaw-model'] = model

  const lastMsg = messages[messages.length - 1]
  console.log(`[gateway] chatCompletion session=${sessionKey} model=${model || 'default'} messages=${messages.length} last=${lastMsg?.content?.slice(0, 80)}...`)

  const body = JSON.stringify({
    model: 'openclaw/main',
    messages,
    max_tokens: maxTokens,
  })

  let response
  try {
    response = await fetch(url, { method: 'POST', headers, body })
  } catch (err) {
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: `Gateway connection failed: ${err.message}` }
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '')
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: `Gateway HTTP ${response.status}: ${errBody.slice(0, 200)}` }
  }

  try {
    const data = await response.json()
    const text = data.choices?.[0]?.message?.content || ''
    const usage = {
      prompt_tokens: data.usage?.prompt_tokens || 0,
      completion_tokens: data.usage?.completion_tokens || 0,
    }

    // Estimate tokens if gateway returns zeros (known limitation)
    if (usage.prompt_tokens === 0) {
      usage.prompt_tokens = Math.ceil(messages.reduce((sum, m) => sum + (m.content?.length || 0), 0) / 4)
    }
    if (usage.completion_tokens === 0) {
      usage.completion_tokens = Math.ceil(text.length / 4)
    }

    console.log(`[gateway] chatCompletion response session=${sessionKey} tokens_in=${usage.prompt_tokens} tokens_out=${usage.completion_tokens} text_len=${text.length}`)

    return { text, usage, error: null }
  } catch (err) {
    return { text: '', usage: { prompt_tokens: 0, completion_tokens: 0 }, error: `Response parse error: ${err.message}` }
  }
}

/**
 * Read gateway config from app_state (same source as WS proxy and Settings page).
 * Re-reads every call — no caching.
 */
export function getGatewayConfig() {
  const state = getAppState()
  return {
    gatewayUrl: state.gatewayUrl || '',
    token: state.token || '',
  }
}
