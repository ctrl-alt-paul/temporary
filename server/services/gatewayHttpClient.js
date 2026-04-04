/**
 * Gateway HTTP Client — sends prompts via OC 3.24 /v1/responses SSE (OpenAI Responses API).
 *
 * Uses /v1/responses instead of /v1/chat/completions because the Responses API
 * returns real token usage in the `response.completed` event. The chat completions
 * endpoint doesn't surface usage through the gateway's OpenAI shim.
 *
 * Reads gateway URL + token from app_state on every call (stateless, picks up Settings changes).
 */
import { getAppState } from '../configStore.js'

/**
 * Send a prompt and stream the SSE response via /v1/responses.
 * @param {string} sessionKey - OC session key
 * @param {string|Array<{type: string, role: string, content: string}>} promptOrMessages - String prompt (backward compat) or messages array
 * @param {object} options
 * @param {string} [options.model] - Model override (x-openclaw-model header)
 * @param {AbortSignal} [options.signal] - AbortController signal for cancellation
 * @param {function} [options.onDelta] - Called with each text delta: (text: string) => void
 * @returns {Promise<{ text: string, usage: { prompt_tokens: number, completion_tokens: number }, error: string|null }>}
 */
export async function sendAndStream(sessionKey, promptOrMessages, options = {}) {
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

  // Support both string (backward compat) and array (multi-turn)
  const input = promptOrMessages

  const inputPreview = typeof input === 'string'
    ? input.slice(0, 100)
    : `[${input.length} messages, last: ${input[input.length - 1]?.content?.slice(0, 80)}...]`
  console.log(`[gateway] sendAndStream session=${sessionKey} model=${model || 'default'} input=${inputPreview}`)

  const body = JSON.stringify({
    model: 'openclaw/main',
    stream: true,
    input,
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

  console.log(`[gateway] Response session=${sessionKey} tokens_in=${usage.prompt_tokens} tokens_out=${usage.completion_tokens} text_len=${accumulated.length}`)

  return { text: accumulated, usage, error: null }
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
