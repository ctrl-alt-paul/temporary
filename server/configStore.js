/**
 * Server-side file storage under server/data/. Used for prompts, app-state (settings + chat last).
 * No user data in browser localStorage; all persisted in app folder.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const dataDir = path.join(__dirname, 'data')

const PROMPTS_FILE = path.join(dataDir, 'prompts.json')
const APP_STATE_FILE = path.join(dataDir, 'app-state.json')

const FIXED_PROMPT_IDS = ['save_to_memory', 'save_to_memory_and_new']

const DEFAULT_PROMPT_BODY =
  'Log session and update memory. Once complete, please give me an overview of what you did and then send another message (by itself) saying only "Memory Saved".'

const SEED_PROMPTS = [
  {
    id: 'save_to_memory',
    title: 'Save to Memory',
    description: 'Ask agent to log session and update memory.',
    body: DEFAULT_PROMPT_BODY,
    fixed: true,
  },
  {
    id: 'save_to_memory_and_new',
    title: 'Save to Memory & Start a New chat',
    description: 'Log to memory, then start a new chat after 10s.',
    body: DEFAULT_PROMPT_BODY,
    fixed: true,
  },
]

const DEFAULT_APP_STATE = {
  gatewayUrl: 'ws://127.0.0.1:18789',
  token: '336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194',
  chatLast: { agent: '', session: '' },
}

function ensureDataDir() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
}

function readJsonFile(filePath, defaultValue) {
  ensureDataDir()
  if (!fs.existsSync(filePath)) return defaultValue
  try {
    const raw = fs.readFileSync(filePath, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return defaultValue
  }
}

function writeJsonFile(filePath, data) {
  ensureDataDir()
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8')
}

/** Returns prompts array; seeds fixed prompts if missing. */
export function getPrompts() {
  const raw = readJsonFile(PROMPTS_FILE, [])
  const list = Array.isArray(raw) ? raw : []
  const byId = new Map(list.filter((p) => p && p.id).map((p) => [p.id, p]))
  let changed = false
  for (const seed of SEED_PROMPTS) {
    if (!byId.has(seed.id)) {
      byId.set(seed.id, { ...seed })
      changed = true
    }
  }
  const result = Array.from(byId.values())
  if (changed) writeJsonFile(PROMPTS_FILE, result)
  return result
}

/** Update one prompt by id. Rejects if id is fixed and payload tries to remove fixed fields. */
export function updatePrompt(id, payload) {
  const list = getPrompts()
  const idx = list.findIndex((p) => p.id === id)
  if (idx === -1) return { ok: false, error: 'Not found' }
  const existing = list[idx]
  if (existing.fixed && payload.id !== undefined && payload.id !== id) return { ok: false, error: 'Cannot change id of fixed prompt' }
  list[idx] = { ...existing, ...payload, id: existing.id, fixed: existing.fixed }
  writeJsonFile(PROMPTS_FILE, list)
  return { ok: true, prompt: list[idx] }
}

/** Add a new prompt (id generated). */
export function addPrompt(payload) {
  const { title = '', description = '', body = '' } = payload
  const list = getPrompts()
  const id = `prompt_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  const prompt = { id, title, description, body, fixed: false }
  list.push(prompt)
  writeJsonFile(PROMPTS_FILE, list)
  return { ok: true, prompt }
}

/** Delete prompt by id. Rejects if fixed. */
export function deletePrompt(id) {
  const list = getPrompts()
  const p = list.find((x) => x.id === id)
  if (!p) return { ok: false, error: 'Not found' }
  if (p.fixed) return { ok: false, error: 'Cannot delete fixed prompt' }
  const next = list.filter((x) => x.id !== id)
  writeJsonFile(PROMPTS_FILE, next)
  return { ok: true }
}

export function getAppState() {
  const raw = readJsonFile(APP_STATE_FILE, DEFAULT_APP_STATE)
  return {
    gatewayUrl: typeof raw.gatewayUrl === 'string' ? raw.gatewayUrl : DEFAULT_APP_STATE.gatewayUrl,
    token: typeof raw.token === 'string' ? raw.token : DEFAULT_APP_STATE.token,
    chatLast: raw.chatLast && typeof raw.chatLast === 'object'
      ? { agent: String(raw.chatLast.agent ?? ''), session: String(raw.chatLast.session ?? '') }
      : DEFAULT_APP_STATE.chatLast,
  }
}

export function putAppState(partial) {
  const current = getAppState()
  const next = {
    gatewayUrl: partial.gatewayUrl !== undefined ? String(partial.gatewayUrl) : current.gatewayUrl,
    token: partial.token !== undefined ? String(partial.token) : current.token,
    chatLast:
      partial.chatLast !== undefined
        ? {
            agent: String(partial.chatLast.agent ?? ''),
            session: String(partial.chatLast.session ?? ''),
          }
        : current.chatLast,
  }
  writeJsonFile(APP_STATE_FILE, next)
  return next
}
