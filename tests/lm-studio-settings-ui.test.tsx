/**
 * UI tests for the LM Studio settings tab.
 * Covers: tab presence, honest applied-vs-OC-only labels, real v1 API controls,
 * removal of unsupported settings, model list, config inputs, no hardcoded styling.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

// ─── Settings Page Tab Presence ─────────────────────────────────────────────

describe('SettingsPage LM Studio tab', () => {
  it('imports LMStudioSettingsTab component', () => {
    const content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')
    expect(content).toContain("import LMStudioSettingsTab from './LMStudioSettingsTab'")
  })

  it('renders Tabs component with general and lm-studio tabs', () => {
    const content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')
    expect(content).toContain('defaultValue="general"')
    expect(content).toContain('value="general"')
    expect(content).toContain('value="lm-studio"')
  })

  it('renders LM Studio tab trigger with icon', () => {
    const content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')
    expect(content).toContain('LM Studio')
    expect(content).toContain('Cpu')
  })

  it('renders LMStudioSettingsTab inside TabsContent', () => {
    const content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'SettingsPage.tsx'), 'utf8')
    expect(content).toContain('<TabsContent value="lm-studio">')
    expect(content).toContain('<LMStudioSettingsTab')
  })
})

// ─── LM Studio Settings Tab Component ──────────────────────────────────────

describe('LMStudioSettingsTab component structure', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'LMStudioSettingsTab.tsx'), 'utf8')
  })

  it('exports a default function component', () => {
    expect(content).toContain('export default function LMStudioSettingsTab()')
  })

  it('has host input field', () => {
    expect(content).toContain('label="Host"')
    expect(content).toContain('setHost')
  })

  it('has port input field', () => {
    expect(content).toContain('label="Port"')
    expect(content).toContain('setPort')
  })

  it('has context length input field', () => {
    expect(content).toContain('label="Context Length"')
    expect(content).toContain('setContextLength')
  })

  it('has max output tokens input field (OC-only)', () => {
    expect(content).toContain('label="Max Output Tokens"')
    expect(content).toContain('setMaxTokens')
  })

  it('has eval batch size input field', () => {
    expect(content).toContain('label="Eval Batch Size"')
    expect(content).toContain('setEvalBatchSize')
  })

  it('uses React Query for model fetching', () => {
    expect(content).toContain("useQuery")
    expect(content).toContain("queryKey: ['lms-models'")
  })

  it('uses mutation for model loading', () => {
    expect(content).toContain('useMutation')
    expect(content).toContain('loadLmsModel')
  })

  it('has a save & sync button', () => {
    expect(content).toContain('Save & Sync Config')
    expect(content).toContain('handleSaveSettings')
  })

  it('shows active model card with cyan accent', () => {
    expect(content).toContain('accent="cyan"')
    expect(content).toContain('Active Model')
  })

  it('shows model loaded status with green badge', () => {
    expect(content).toContain("variant=\"green\"")
    expect(content).toContain('>Loaded<')
  })

  it('has model library section', () => {
    expect(content).toContain('Model Library')
    expect(content).toContain('HardDrive')
  })

  it('has connection status section', () => {
    expect(content).toContain('LM Studio Connection')
    expect(content).toContain('Connected')
    expect(content).toContain('Disconnected')
  })
})

// ─── Honest Applied-vs-OC-Only Labels ──────────────────────────────────────

describe('LM Studio tab: honest applied-vs-OC-only distinction', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'LMStudioSettingsTab.tsx'), 'utf8')
  })

  it('has a "Load Settings" section with "Applied to LM Studio" badge', () => {
    expect(content).toContain('Load Settings')
    expect(content).toContain('Applied to LM Studio')
  })

  it('has an "OpenClaw Config" section with "OC Only" badge', () => {
    expect(content).toContain('OpenClaw Config')
    expect(content).toContain('OC Only')
  })

  it('explains that load settings are sent to LMS REST API', () => {
    expect(content).toContain('sent to LM Studio via its REST API when you load a model')
  })

  it('explains that OC-only settings are NOT sent to LM Studio', () => {
    expect(content).toContain('not</strong> sent to LM Studio')
  })

  it('explains max tokens is used by OpenClaw for response budgeting', () => {
    expect(content).toContain('Max output tokens is used by OpenClaw for response budgeting')
  })

  it('context length is in the LMS-applied section (not OC-only)', () => {
    // Context length should appear in the Load Settings card, before the OC Config card
    const loadSettingsIdx = content.indexOf('Load Settings')
    const ocConfigIdx = content.indexOf('OpenClaw Config')
    const contextLengthIdx = content.indexOf('label="Context Length"')
    expect(loadSettingsIdx).toBeLessThan(contextLengthIdx)
    expect(contextLengthIdx).toBeLessThan(ocConfigIdx)
  })

  it('max output tokens is in the OC-only section (not LMS-applied)', () => {
    const ocConfigIdx = content.indexOf('OpenClaw Config')
    const maxTokensIdx = content.indexOf('label="Max Output Tokens"')
    expect(maxTokensIdx).toBeGreaterThan(ocConfigIdx)
  })
})

// ─── Real v1 API Controls ──────────────────────────────────────────────────

describe('LM Studio tab: v1 REST API-supported controls', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'LMStudioSettingsTab.tsx'), 'utf8')
  })

  it('has flash attention toggle', () => {
    expect(content).toContain('Flash Attention')
    expect(content).toContain('flashAttention')
    expect(content).toContain('setFlashAttention')
  })

  it('has KV cache offload toggle', () => {
    expect(content).toContain('Offload KV Cache to GPU')
    expect(content).toContain('kvCacheOffloadToGpu')
    expect(content).toContain('setKvCacheOffloadToGpu')
  })

  it('uses ToggleSwitch components for boolean settings', () => {
    expect(content).toContain('ToggleSwitch')
    expect(content).toContain("import { ToggleSwitch } from '@/components/ui/ToggleSwitch'")
  })

  it('does NOT have generic GPU offload text input (unsupported by v1 REST)', () => {
    expect(content).not.toContain('label="GPU Offload"')
    expect(content).not.toContain('setGpuOffload')
  })

  it('does NOT have CPU threads input (unsupported by v1 REST)', () => {
    expect(content).not.toContain('label="CPU Threads"')
    expect(content).not.toContain('setCpuThreads')
  })

  it('does NOT have max concurrent predictions input (unsupported by v1 REST)', () => {
    expect(content).not.toContain('label="Max Concurrent Predictions"')
    expect(content).not.toContain('setMaxConcurrent')
  })
})

// ─── Loaded Instance Display ───────────────────────────────────────────────

describe('LM Studio tab: loaded instance info display', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'LMStudioSettingsTab.tsx'), 'utf8')
  })

  it('uses loadedInstances from API response', () => {
    expect(content).toContain('loadedInstances')
  })

  it('shows loaded config from active instance', () => {
    expect(content).toContain('Loaded Config')
    expect(content).toContain('activeInstance.config')
  })

  it('shows unload feedback after successful load', () => {
    expect(content).toContain('Unloaded')
    expect(content).toContain('previous instance(s) first')
  })
})

// ─── No Hardcoded Styling Values ────────────────────────────────────────────

describe('LM Studio tab uses design tokens only (no hardcoded colors)', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'features', 'settings', 'LMStudioSettingsTab.tsx'), 'utf8')
  })

  it('does not contain hardcoded hex color values', () => {
    const lines = content.split('\n')
    const codeLines = lines.filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('import'))
    const hexPattern = /#[0-9a-fA-F]{3,8}\b/
    for (const line of codeLines) {
      expect(line).not.toMatch(hexPattern)
    }
  })

  it('does not contain hardcoded rgb/rgba values', () => {
    const lines = content.split('\n')
    const codeLines = lines.filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('*'))
    const rgbPattern = /rgba?\(\s*\d/
    for (const line of codeLines) {
      expect(line).not.toMatch(rgbPattern)
    }
  })

  it('does not use inline style objects with color values', () => {
    expect(content).not.toMatch(/style=\{\{[^}]*(?:color|background|borderColor)\s*:/)
  })
})

// ─── Frontend Service Contract ──────────────────────────────────────────────

describe('LMStudioService frontend API contract', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'src', 'services', 'LMStudioService.ts'), 'utf8')
  })

  it('exports getLmStudioSettings function', () => {
    expect(content).toContain('export async function getLmStudioSettings')
  })

  it('exports listLmsModels function', () => {
    expect(content).toContain('export async function listLmsModels')
  })

  it('exports loadLmsModel function', () => {
    expect(content).toContain('export async function loadLmsModel')
  })

  it('exports saveLmsSettings function', () => {
    expect(content).toContain('export async function saveLmsSettings')
  })

  it('defines LMSModel type with loaded_instances field', () => {
    expect(content).toContain('loaded_instances?')
  })

  it('defines LMSLoadedInstance type', () => {
    expect(content).toContain('export interface LMSLoadedInstance')
    expect(content).toContain('instanceId: string')
    expect(content).toContain('modelId: string')
  })

  it('defines LMSSettings with v1 REST-supported fields', () => {
    expect(content).toContain('evalBatchSize: number')
    expect(content).toContain('flashAttention: boolean')
    expect(content).toContain('kvCacheOffloadToGpu: boolean')
  })

  it('does NOT define unsupported fields in LMSSettings', () => {
    // gpuOffload (generic string), cpuThreads, maxConcurrent are not v1 REST supported
    expect(content).not.toMatch(/gpuOffload:\s*string/)
    expect(content).not.toMatch(/cpuThreads:\s*number/)
    expect(content).not.toMatch(/maxConcurrent:\s*number/)
  })

  it('uses /api/lm-studio base path', () => {
    expect(content).toContain("'/api/lm-studio'")
  })
})

// ─── Backend Route Contract ─────────────────────────────────────────────────

describe('LM Studio backend routes', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'server', 'routes', 'lmStudio.js'), 'utf8')
  })

  it('registers GET /api/lm-studio/settings', () => {
    expect(content).toContain("router.get('/api/lm-studio/settings'")
  })

  it('registers GET /api/lm-studio/models', () => {
    expect(content).toContain("router.get('/api/lm-studio/models'")
  })

  it('registers POST /api/lm-studio/load', () => {
    expect(content).toContain("router.post('/api/lm-studio/load'")
  })

  it('registers PUT /api/lm-studio/settings', () => {
    expect(content).toContain("router.put('/api/lm-studio/settings'")
  })

  it('imports loadModelExclusive for single-active enforcement', () => {
    expect(content).toContain('loadModelExclusive')
  })

  it('imports getLoadedInstances for instance discovery', () => {
    expect(content).toContain('getLoadedInstances')
  })

  it('returns loadedInstances in models endpoint', () => {
    expect(content).toContain('loadedInstances')
  })

  it('uses v1 REST API (not v0, not chat-completions)', () => {
    expect(content).not.toContain('/v0/')
    expect(content).not.toContain('chat/completions')
    expect(content).not.toContain('messages:')
    expect(content).not.toContain("'ping'")
  })

  it('is registered in server/index.js', () => {
    const indexContent = readFileSync(join(ROOT, 'server', 'index.js'), 'utf8')
    expect(indexContent).toContain("import registerLmStudio from './routes/lmStudio.js'")
    expect(indexContent).toContain('registerLmStudio(router)')
  })
})

// ─── Backend Service Contract ──────────────────────────────────────────────

describe('LM Studio backend service uses v1 REST API', () => {
  let content: string

  beforeEach(() => {
    content = readFileSync(join(ROOT, 'server', 'services', 'lmStudioService.js'), 'utf8')
  })

  it('uses /api/v1/models for listing', () => {
    expect(content).toContain('/api/v1/models')
  })

  it('uses /api/v1/models/load for loading', () => {
    expect(content).toContain('/api/v1/models/load')
  })

  it('uses /api/v1/models/unload for unloading', () => {
    expect(content).toContain('/api/v1/models/unload')
  })

  it('does NOT use v0 API', () => {
    expect(content).not.toContain('/api/v0/')
  })

  it('does NOT use chat-completions for loading', () => {
    expect(content).not.toContain('chat/completions')
    expect(content).not.toContain("content: 'ping'")
  })

  it('exports loadModelExclusive for unload-before-load', () => {
    expect(content).toContain('export async function loadModelExclusive')
  })

  it('exports getLoadedInstances for instance parsing', () => {
    expect(content).toContain('export function getLoadedInstances')
  })

  it('exports unloadModel for explicit unload via instance_id', () => {
    expect(content).toContain('export async function unloadModel')
    expect(content).toContain('instance_id')
  })

  it('sends echo_load_config: true during load', () => {
    expect(content).toContain('echo_load_config: true')
  })

  it('supports context_length in load body', () => {
    expect(content).toContain('body.context_length')
  })

  it('supports eval_batch_size in load body', () => {
    expect(content).toContain('body.eval_batch_size')
  })

  it('supports flash_attention in load body', () => {
    expect(content).toContain('body.flash_attention')
  })

  it('supports offload_kv_cache_to_gpu in load body', () => {
    expect(content).toContain('body.offload_kv_cache_to_gpu')
  })
})
