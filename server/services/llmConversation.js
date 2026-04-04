/**
 * LLM Conversation Engine — sends prompts, validates responses, retries with corrections.
 * Standard pattern for all Discovery & Validation LLM interactions.
 *
 * Every interaction follows: prompt -> parse -> validate -> retry if invalid.
 * All passes reuse the same session key so the model has full conversation context.
 */

import { sendAndStream } from './gatewayHttpClient.js'
import { setSessionLabel } from './gatewayWsUtil.js'

const MAX_RETRIES = 3

/**
 * Send a prompt and validate the response. Retry with corrections if invalid.
 *
 * @param {string} sessionKey - OC session key (reuse for multi-turn)
 * @param {string} prompt - The prompt to send
 * @param {object} options
 * @param {string} options.model - Model override
 * @param {function} options.validate - (parsedJson) => { valid: boolean, errors: string[] }
 * @param {string} options.label - Session label for OC
 * @param {object} options.expectedSchema - Description of expected JSON structure for correction prompts
 * @returns {{ data: object|null, raw: string, usage: { prompt_tokens, completion_tokens }, retries: number, errors: string[] }}
 */
export async function sendAndValidate(sessionKey, prompt, options = {}) {
  const { model, validate, label, expectedSchema } = options
  const totalUsage = { prompt_tokens: 0, completion_tokens: 0 }
  let lastErrors = []
  let retries = 0
  let parsed = null

  // Send initial prompt
  const result = await sendAndStream(sessionKey, prompt, { model })
  accumulateUsage(totalUsage, result.usage)

  if (label) {
    await setSessionLabel(sessionKey, label).catch(() => {})
  }

  if (result.error) {
    return { data: null, raw: result.text, usage: totalUsage, retries: 0, errors: [`LLM error: ${result.error}`] }
  }

  // Parse + validate
  parsed = parseJsonSafe(result.text)

  if (parsed && validate) {
    const validation = validate(parsed)
    if (validation.valid) {
      return { data: parsed, raw: result.text, usage: totalUsage, retries: 0, errors: [] }
    }
    lastErrors = validation.errors
  } else if (parsed && !validate) {
    return { data: parsed, raw: result.text, usage: totalUsage, retries: 0, errors: [] }
  } else {
    lastErrors = ['Response was not valid JSON']
  }

  // Retry loop
  while (retries < MAX_RETRIES) {
    retries++
    const correction = buildCorrectionPrompt(lastErrors, expectedSchema)

    const retryResult = await sendAndStream(sessionKey, correction, { model })
    accumulateUsage(totalUsage, retryResult.usage)

    if (retryResult.error) {
      lastErrors = [`LLM error on retry ${retries}: ${retryResult.error}`]
      continue
    }

    parsed = parseJsonSafe(retryResult.text)

    if (!parsed) {
      lastErrors = [`Retry ${retries}: still not valid JSON`]
      continue
    }

    if (validate) {
      const validation = validate(parsed)
      if (validation.valid) {
        return { data: parsed, raw: retryResult.text, usage: totalUsage, retries, errors: [] }
      }
      lastErrors = validation.errors
    } else {
      return { data: parsed, raw: retryResult.text, usage: totalUsage, retries, errors: [] }
    }
  }

  // Max retries exhausted — return whatever we have
  return { data: parsed, raw: result.text, usage: totalUsage, retries, errors: lastErrors }
}

/**
 * Build a correction prompt that lists specific errors and expected format.
 */
export function buildCorrectionPrompt(errors, expectedSchema) {
  let prompt = 'Your previous response had issues:\n'
  for (const err of errors) {
    prompt += `- ${err}\n`
  }
  prompt += '\nPlease fix these issues and return ONLY valid JSON. No markdown fences, no commentary, no explanation.\n'
  if (expectedSchema) {
    prompt += `\nExpected format:\n\`\`\`json\n${JSON.stringify(expectedSchema, null, 2)}\n\`\`\`\n`
  }
  return prompt
}

/**
 * Parse JSON from LLM text, stripping markdown fences and extracting embedded JSON.
 */
export function parseJsonSafe(text) {
  if (!text) return null
  let cleaned = text.trim()

  // Strip markdown fences
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '')
  }

  try {
    return JSON.parse(cleaned)
  } catch {
    // Try to extract JSON object
    const objMatch = cleaned.match(/\{[\s\S]*\}/)
    if (objMatch) {
      try { return JSON.parse(objMatch[0]) } catch { /* fall through */ }
    }
    // Try to extract JSON array
    const arrMatch = cleaned.match(/\[[\s\S]*\]/)
    if (arrMatch) {
      try { return JSON.parse(arrMatch[0]) } catch { /* fall through */ }
    }
    return null
  }
}

function accumulateUsage(total, usage) {
  total.prompt_tokens += usage?.prompt_tokens || 0
  total.completion_tokens += usage?.completion_tokens || 0
}
