/**
 * LLM Conversation Engine — multi-turn conversations with validation gates.
 *
 * Uses /v1/chat/completions (not /v1/responses) for real multi-turn support.
 * The gateway passes the messages array directly to the provider — no history collapsing.
 *
 * Each send() call:
 * 1. Appends the user prompt to history
 * 2. Sends FULL message history via chatCompletion
 * 3. Appends the assistant response to history
 * 4. Validates the response
 * 5. If invalid: appends correction as new user message, sends again (model sees its mistake)
 */

import { chatCompletion } from './gatewayHttpClient.js'
import { setSessionLabel } from './gatewayWsUtil.js'

const MAX_RETRIES = 3

/**
 * Create a conversation instance that maintains history across multiple calls.
 * @param {string} sessionKey - OC session key (for tracking/labelling)
 * @param {string|null} model - Model override
 */
export function createConversation(sessionKey, model = null) {
  const messages = []  // Array of { role: "user"|"assistant"|"system", content: "..." }
  let totalUsage = { prompt_tokens: 0, completion_tokens: 0 }

  return {
    /** Get the current message history */
    getHistory() { return [...messages] },

    /** Get accumulated token usage */
    getUsage() { return { ...totalUsage } },

    /**
     * Send a prompt, validate the response, retry with corrections if invalid.
     * @param {string} prompt — The user message
     * @param {object} options
     * @param {function} options.validate — (parsedJson) => { valid: boolean, errors: string[] }
     * @param {string} options.label — Session label for OC
     * @param {object} options.expectedSchema — JSON example for correction prompts
     * @returns {Promise<{ data: object|null, raw: string, usage: object, retries: number, errors: string[] }>}
     */
    async send(prompt, options = {}) {
      const { validate, label, expectedSchema } = options

      // Add user message to history
      messages.push({ role: 'user', content: prompt })

      const turnNum = messages.filter(m => m.role === 'user').length
      console.log(`[llmConversation] Turn ${turnNum} session=${sessionKey} messages=${messages.length} prompt=${prompt.slice(0, 100)}...`)

      // Send full history via /v1/chat/completions
      const result = await chatCompletion(sessionKey, [...messages], { model })
      totalUsage.prompt_tokens += result.usage.prompt_tokens
      totalUsage.completion_tokens += result.usage.completion_tokens

      if (label) {
        await setSessionLabel(sessionKey, label).catch(() => {})
      }

      if (result.error) {
        console.error(`[llmConversation] LLM error session=${sessionKey}: ${result.error}`)
        messages.push({ role: 'assistant', content: result.text || '' })
        return { data: null, raw: result.text, usage: { ...totalUsage }, retries: 0, errors: [`LLM error: ${result.error}`] }
      }

      // Add assistant response to history
      messages.push({ role: 'assistant', content: result.text })

      console.log(`[llmConversation] Response session=${sessionKey} tokens_out=${result.usage.completion_tokens} text_len=${result.text.length}`)

      // Parse JSON
      let parsed = parseJsonSafe(result.text)
      let lastErrors = []

      if (parsed && validate) {
        const validation = validate(parsed)
        if (validation.valid) {
          console.log(`[llmConversation] Validated OK session=${sessionKey}`)
          return { data: parsed, raw: result.text, usage: { ...totalUsage }, retries: 0, errors: [] }
        }
        lastErrors = validation.errors
        console.warn(`[llmConversation] Validation failed session=${sessionKey}: ${lastErrors.join('; ')}`)
      } else if (parsed && !validate) {
        return { data: parsed, raw: result.text, usage: { ...totalUsage }, retries: 0, errors: [] }
      } else {
        lastErrors = ['Response was not valid JSON']
        console.warn(`[llmConversation] JSON parse failed session=${sessionKey}`)
      }

      // Retry loop — each retry is a new turn in the conversation
      let retries = 0
      while (retries < MAX_RETRIES) {
        retries++
        const correction = buildCorrectionPrompt(lastErrors, expectedSchema)

        // Add correction as user message — model sees what went wrong
        messages.push({ role: 'user', content: correction })

        console.log(`[llmConversation] Retry ${retries}/${MAX_RETRIES} session=${sessionKey}: ${lastErrors.join('; ')}`)

        const retryResult = await chatCompletion(sessionKey, [...messages], { model })
        totalUsage.prompt_tokens += retryResult.usage.prompt_tokens
        totalUsage.completion_tokens += retryResult.usage.completion_tokens

        if (retryResult.error) {
          messages.push({ role: 'assistant', content: retryResult.text || '' })
          lastErrors = [`LLM error on retry ${retries}: ${retryResult.error}`]
          continue
        }

        messages.push({ role: 'assistant', content: retryResult.text })

        parsed = parseJsonSafe(retryResult.text)

        if (!parsed) {
          lastErrors = [`Retry ${retries}: still not valid JSON`]
          continue
        }

        if (validate) {
          const validation = validate(parsed)
          if (validation.valid) {
            console.log(`[llmConversation] Retry ${retries} validated OK session=${sessionKey}`)
            return { data: parsed, raw: retryResult.text, usage: { ...totalUsage }, retries, errors: [] }
          }
          lastErrors = validation.errors
        } else {
          return { data: parsed, raw: retryResult.text, usage: { ...totalUsage }, retries, errors: [] }
        }
      }

      // Max retries exhausted
      console.error(`[llmConversation] Max retries exhausted session=${sessionKey}: ${lastErrors.join('; ')}`)
      return { data: parsed, raw: '', usage: { ...totalUsage }, retries, errors: lastErrors }
    },
  }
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
