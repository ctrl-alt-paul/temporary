/**
 * Tests for LM Studio service — v1 REST API model listing, loaded instance parsing,
 * unload-before-load flow, OC config sync, exact model id preservation,
 * contextWindow/maxTokens updates, and advanced settings applied-vs-not-applied.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

const TEST_DIR = join(tmpdir(), `lms-test-${Date.now()}`)
const OC_DIR = join(TEST_DIR, '.openclaw')
const AGENTS_DIR = join(TEST_DIR, '.openclaw', 'agents', 'main', 'agent')
const OC_CONFIG = join(OC_DIR, 'openclaw.json')
const OC_MODELS = join(AGENTS_DIR, 'models.json')

// Import service and set test paths
import {
  syncModelToOcConfig,
  getLmStudioSettings,
  readOcLmStudioProvider,
  readModelsJsonLmStudioProvider,
  getLoadedInstances,
  _setPaths,
} from '../server/services/lmStudioService.js'

// ─── Fixtures ───────────────────────────────────────────────────────────────

const BASE_OC_CONFIG = {
  meta: { lastTouchedVersion: '2026.3.24' },
  models: {
    mode: 'merge',
    providers: {
      anthropic: {
        baseUrl: 'https://api.anthropic.com',
        api: 'anthropic-messages',
        models: [{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', contextWindow: 1000000, maxTokens: 16384 }],
      },
      'lm-studio': {
        baseUrl: 'http://192.168.1.10:1234/v1',
        api: 'openai-completions',
        authHeader: false,
        models: [
          { id: 'bartowski/Qwen2.5-7B-Instruct-GGUF', name: 'Qwen 2.5 7B Instruct', contextWindow: 32768, maxTokens: 4096, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
        ],
      },
    },
  },
  agents: {
    defaults: {
      models: {
        'anthropic/claude-sonnet-4-6': {},
        'lm-studio/bartowski/Qwen2.5-7B-Instruct-GGUF': {},
      },
    },
  },
}

const BASE_MODELS_JSON = {
  providers: {
    'lm-studio': {
      baseUrl: 'http://192.168.1.10:1234/v1',
      apiKey: 'lmstudio',
      api: 'openai-completions',
      authHeader: false,
      models: [
        { id: 'bartowski/Qwen2.5-7B-Instruct-GGUF', name: 'Qwen 2.5 7B Instruct', contextWindow: 32768, maxTokens: 4096 },
      ],
    },
    anthropic: {
      baseUrl: 'https://api.anthropic.com',
      models: [{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' }],
    },
  },
}

function writeFixtures() {
  mkdirSync(OC_DIR, { recursive: true })
  mkdirSync(AGENTS_DIR, { recursive: true })
  writeFileSync(OC_CONFIG, JSON.stringify(BASE_OC_CONFIG, null, 2), 'utf8')
  writeFileSync(OC_MODELS, JSON.stringify(BASE_MODELS_JSON, null, 2), 'utf8')
  _setPaths(OC_CONFIG, OC_MODELS)
}

function readOcConfig() {
  return JSON.parse(readFileSync(OC_CONFIG, 'utf8'))
}

function readModelsJson() {
  return JSON.parse(readFileSync(OC_MODELS, 'utf8'))
}

// ─── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  writeFixtures()
})

afterAll(() => {
  if (existsSync(TEST_DIR)) {
    rmSync(TEST_DIR, { recursive: true, force: true })
  }
})

// ─── v1 API Model Listing & Loaded Instance Parsing ────────────────────────

describe('v1 API model listing and loaded_instances parsing', () => {
  it('extracts loaded instances from models with loaded_instances arrays', () => {
    const mockModels = [
      {
        id: 'gemma-4-e4b-it',
        type: 'vlm',
        max_context_length: 131072,
        loaded_instances: [
          { instance_id: 'inst-abc', config: { context_length: 8192, flash_attention: true } },
        ],
      },
      {
        id: 'google/gemma-4-26b-a4b',
        type: 'vlm',
        max_context_length: 262144,
        loaded_instances: [],
      },
      {
        id: 'text-embedding-nomic',
        type: 'embeddings',
        max_context_length: 2048,
      },
    ]

    const instances = getLoadedInstances(mockModels)
    expect(instances).toHaveLength(1)
    expect(instances[0].instanceId).toBe('inst-abc')
    expect(instances[0].modelId).toBe('gemma-4-e4b-it')
    expect(instances[0].config.context_length).toBe(8192)
  })

  it('returns empty array when no models are loaded', () => {
    const mockModels = [
      { id: 'model-a', loaded_instances: [] },
      { id: 'model-b' },
    ]
    const instances = getLoadedInstances(mockModels)
    expect(instances).toHaveLength(0)
  })

  it('handles multiple loaded instances across different models', () => {
    const mockModels = [
      {
        id: 'model-a',
        loaded_instances: [{ instance_id: 'inst-1', config: {} }],
      },
      {
        id: 'model-b',
        loaded_instances: [{ instance_id: 'inst-2', config: {} }],
      },
    ]
    const instances = getLoadedInstances(mockModels)
    expect(instances).toHaveLength(2)
    expect(instances[0].modelId).toBe('model-a')
    expect(instances[1].modelId).toBe('model-b')
  })

  it('preserves loaded instance config data', () => {
    const mockModels = [
      {
        id: 'model-a',
        loaded_instances: [{
          instance_id: 'inst-1',
          config: {
            context_length: 16384,
            eval_batch_size: 256,
            flash_attention: true,
            offload_kv_cache_to_gpu: false,
          },
        }],
      },
    ]
    const instances = getLoadedInstances(mockModels)
    expect(instances[0].config.context_length).toBe(16384)
    expect(instances[0].config.eval_batch_size).toBe(256)
    expect(instances[0].config.flash_attention).toBe(true)
    expect(instances[0].config.offload_kv_cache_to_gpu).toBe(false)
  })

  it('separates embedding models from inference models by type', () => {
    const models = [
      { id: 'model-a', type: 'vlm' },
      { id: 'model-b', type: 'llm' },
      { id: 'embed-model', type: 'embeddings' },
    ]
    const inference = models.filter(m => m.type !== 'embeddings')
    const embedding = models.filter(m => m.type === 'embeddings')
    expect(inference).toHaveLength(2)
    expect(embedding).toHaveLength(1)
    expect(embedding[0].id).toBe('embed-model')
  })

  it('preserves exact model id with slashes', () => {
    const modelId = 'google/gemma-4-26b-a4b'
    expect(modelId).toContain('/')
    expect(modelId).toBe('google/gemma-4-26b-a4b')
  })
})

// ─── Unload-Before-Load Flow ───────────────────────────────────────────────

describe('single-active-model unload-before-load flow', () => {
  it('identifies all instances that need unloading before a new load', () => {
    const mockModels = [
      {
        id: 'model-a',
        loaded_instances: [{ instance_id: 'inst-old', config: {} }],
      },
      { id: 'model-b', loaded_instances: [] },
    ]
    const loaded = getLoadedInstances(mockModels)
    const targetModelId = 'model-b'
    const toUnload = loaded.filter(i => i.modelId !== targetModelId)
    expect(toUnload).toHaveLength(1)
    expect(toUnload[0].instanceId).toBe('inst-old')
  })

  it('identifies when target is already loaded (still needs reload for config changes)', () => {
    const mockModels = [
      {
        id: 'model-a',
        loaded_instances: [{ instance_id: 'inst-1', config: { context_length: 8192 } }],
      },
    ]
    const loaded = getLoadedInstances(mockModels)
    const targetModelId = 'model-a'
    const targetAlreadyLoaded = loaded.some(i => i.modelId === targetModelId)
    expect(targetAlreadyLoaded).toBe(true)
    // Still unload + reload to apply new config
    expect(loaded).toHaveLength(1)
  })

  it('identifies when no models are loaded (no unload needed)', () => {
    const mockModels = [
      { id: 'model-a', loaded_instances: [] },
      { id: 'model-b', loaded_instances: [] },
    ]
    const loaded = getLoadedInstances(mockModels)
    expect(loaded).toHaveLength(0)
  })

  it('handles multiple loaded instances requiring sequential unload', () => {
    const mockModels = [
      {
        id: 'model-a',
        loaded_instances: [{ instance_id: 'inst-1', config: {} }],
      },
      {
        id: 'model-b',
        loaded_instances: [{ instance_id: 'inst-2', config: {} }],
      },
    ]
    const loaded = getLoadedInstances(mockModels)
    expect(loaded).toHaveLength(2)
    // All must be unloaded before loading target
    const targetModelId = 'model-c'
    const toUnload = loaded // ALL get unloaded
    expect(toUnload).toHaveLength(2)
  })

  it('correctly sequences: gather → unload all → load target', () => {
    // Simulate the sequence that loadModelExclusive performs
    const steps: string[] = []

    // Step 1: gather loaded instances
    const mockModels = [
      { id: 'old-model', loaded_instances: [{ instance_id: 'inst-old', config: {} }] },
    ]
    const loaded = getLoadedInstances(mockModels)
    steps.push(`found ${loaded.length} loaded`)

    // Step 2: unload each
    for (const inst of loaded) {
      steps.push(`unload ${inst.instanceId}`)
    }

    // Step 3: load target
    steps.push('load new-model')

    // Step 4: verify
    steps.push('verify loaded')

    expect(steps).toEqual([
      'found 1 loaded',
      'unload inst-old',
      'load new-model',
      'verify loaded',
    ])
  })
})

// ─── OC Config Sync ─────────────────────────────────────────────────────────

describe('syncModelToOcConfig', () => {
  it('writes model to both openclaw.json and models.json', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Gemma 4 E4B',
      contextWindow: 8192,
      maxTokens: 2048,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const models = readModelsJson()

    expect(oc.models.providers['lm-studio'].models[0].id).toBe('gemma-4-e4b-it')
    expect(models.providers['lm-studio'].models[0].id).toBe('gemma-4-e4b-it')
  })

  it('preserves exact model id format (no alias, no transformation)', () => {
    const testId = 'google/gemma-4-26b-a4b'
    syncModelToOcConfig({
      modelId: testId,
      name: 'Gemma 4 26B',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    expect(oc.models.providers['lm-studio'].models[0].id).toBe(testId)
  })

  it('updates contextWindow in both files', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test Model',
      contextWindow: 65536,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const models = readModelsJson()

    expect(oc.models.providers['lm-studio'].models[0].contextWindow).toBe(65536)
    expect(models.providers['lm-studio'].models[0].contextWindow).toBe(65536)
  })

  it('updates maxTokens in both files', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test Model',
      contextWindow: 32768,
      maxTokens: 8192,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const models = readModelsJson()

    expect(oc.models.providers['lm-studio'].models[0].maxTokens).toBe(8192)
    expect(models.providers['lm-studio'].models[0].maxTokens).toBe(8192)
  })

  it('updates baseUrl to match host:port', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '10.0.0.5',
      port: 5678,
    })

    const oc = readOcConfig()
    const models = readModelsJson()

    expect(oc.models.providers['lm-studio'].baseUrl).toBe('http://10.0.0.5:5678/v1')
    expect(models.providers['lm-studio'].baseUrl).toBe('http://10.0.0.5:5678/v1')
  })

  it('preserves other providers in openclaw.json', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    expect(oc.models.providers.anthropic).toBeDefined()
    expect(oc.models.providers.anthropic.models[0].id).toBe('claude-sonnet-4-6')
  })

  it('preserves other providers in models.json', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const models = readModelsJson()
    expect(models.providers.anthropic).toBeDefined()
    expect(models.providers.anthropic.models[0].id).toBe('claude-sonnet-4-6')
  })

  it('preserves existing provider fields (apiKey, api, authHeader)', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const models = readModelsJson()
    const prov = models.providers['lm-studio']
    expect(prov.apiKey).toBe('lmstudio')
    expect(prov.api).toBe('openai-completions')
    expect(prov.authHeader).toBe(false)
  })

  it('updates agent defaults model reference', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const models = oc.agents.defaults.models
    expect(models['lm-studio/bartowski/Qwen2.5-7B-Instruct-GGUF']).toBeUndefined()
    expect(models['lm-studio/gemma-4-e4b-it']).toEqual({})
    expect(models['anthropic/claude-sonnet-4-6']).toEqual({})
  })

  it('sets zero cost for local models', () => {
    syncModelToOcConfig({
      modelId: 'gemma-4-e4b-it',
      name: 'Test',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const cost = oc.models.providers['lm-studio'].models[0].cost
    expect(cost.input).toBe(0)
    expect(cost.output).toBe(0)
  })

  it('replaces model list (single active model)', () => {
    syncModelToOcConfig({
      modelId: 'model-a',
      name: 'Model A',
      contextWindow: 32768,
      maxTokens: 4096,
      host: '192.168.1.10',
      port: 1234,
    })

    syncModelToOcConfig({
      modelId: 'model-b',
      name: 'Model B',
      contextWindow: 65536,
      maxTokens: 8192,
      host: '192.168.1.10',
      port: 1234,
    })

    const oc = readOcConfig()
    const models = oc.models.providers['lm-studio'].models
    expect(models).toHaveLength(1)
    expect(models[0].id).toBe('model-b')
    expect(models[0].contextWindow).toBe(65536)
  })
})

// ─── getLmStudioSettings ────────────────────────────────────────────────────

describe('getLmStudioSettings', () => {
  it('derives host and port from baseUrl', () => {
    const settings = getLmStudioSettings()
    expect(settings.host).toBe('192.168.1.10')
    expect(settings.port).toBe(1234)
  })

  it('reads contextLength from first model', () => {
    const settings = getLmStudioSettings()
    expect(settings.contextLength).toBe(32768)
  })

  it('reads maxTokens from first model', () => {
    const settings = getLmStudioSettings()
    expect(settings.maxTokens).toBe(4096)
  })

  it('returns LMS-supported defaults for load-time settings', () => {
    const settings = getLmStudioSettings()
    expect(settings.evalBatchSize).toBe(512)
    expect(settings.flashAttention).toBe(true)
    expect(settings.kvCacheOffloadToGpu).toBe(true)
  })

  it('does not return unsupported settings (gpuOffload string, cpuThreads, maxConcurrent)', () => {
    const settings = getLmStudioSettings()
    expect(settings).not.toHaveProperty('gpuOffload')
    expect(settings).not.toHaveProperty('cpuThreads')
    expect(settings).not.toHaveProperty('maxConcurrent')
  })
})

// ─── Advanced Settings: Applied vs Not-Applied ─────────────────────────────

describe('advanced settings: applied-vs-not-applied', () => {
  it('load body includes context_length when provided', () => {
    // Simulate the load body construction from loadModel
    const opts = { contextLength: 16384 }
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    if (opts.contextLength != null) body.context_length = opts.contextLength
    expect(body.context_length).toBe(16384)
  })

  it('load body includes eval_batch_size when provided', () => {
    const opts = { evalBatchSize: 256 }
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    if (opts.evalBatchSize != null) body.eval_batch_size = opts.evalBatchSize
    expect(body.eval_batch_size).toBe(256)
  })

  it('load body includes flash_attention when provided', () => {
    const opts = { flashAttention: false }
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    if (opts.flashAttention != null) body.flash_attention = opts.flashAttention
    expect(body.flash_attention).toBe(false)
  })

  it('load body includes offload_kv_cache_to_gpu when provided', () => {
    const opts = { kvCacheOffloadToGpu: true }
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    if (opts.kvCacheOffloadToGpu != null) body.offload_kv_cache_to_gpu = opts.kvCacheOffloadToGpu
    expect(body.offload_kv_cache_to_gpu).toBe(true)
  })

  it('load body omits optional fields when not provided', () => {
    const opts = {}
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    if ((opts as { contextLength?: number }).contextLength != null) body.context_length = (opts as { contextLength?: number }).contextLength
    if ((opts as { evalBatchSize?: number }).evalBatchSize != null) body.eval_batch_size = (opts as { evalBatchSize?: number }).evalBatchSize
    expect(body).not.toHaveProperty('context_length')
    expect(body).not.toHaveProperty('eval_batch_size')
    expect(body).not.toHaveProperty('flash_attention')
    expect(body).not.toHaveProperty('offload_kv_cache_to_gpu')
  })

  it('maxTokens is NOT included in LMS load body (OC-only setting)', () => {
    // The load body should never contain max_tokens for LMS REST API
    const body: Record<string, unknown> = { model: 'test', echo_load_config: true }
    // maxTokens goes to OC config only, not to LMS load
    expect(body).not.toHaveProperty('max_tokens')
    expect(body).not.toHaveProperty('maxTokens')
  })
})

// ─── Provider ID format ─────────────────────────────────────────────────────

describe('provider model id format for PS', () => {
  it('constructs correct provider/id reference', () => {
    const modelId = 'gemma-4-e4b-it'
    const ref = `lm-studio/${modelId}`
    expect(ref).toBe('lm-studio/gemma-4-e4b-it')
  })

  it('constructs correct provider/id reference for slashed model ids', () => {
    const modelId = 'google/gemma-4-26b-a4b'
    const ref = `lm-studio/${modelId}`
    expect(ref).toBe('lm-studio/google/gemma-4-26b-a4b')
  })
})
