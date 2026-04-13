# Phase 2, Backend API and Config Sync

## New backend files
- `server/services/ollamaService.js`
- `server/routes/ollama.js`

## Route surface
- `GET /api/ollama/settings`
- `PUT /api/ollama/settings`
- `GET /api/ollama/models?host=&port=`
- `GET /api/ollama/running?host=&port=`
- `POST /api/ollama/show`
- `POST /api/ollama/load`
- `POST /api/ollama/unload`
- `POST /api/ollama/pull`
- `DELETE /api/ollama/model`
- `GET /api/ollama/version?host=&port=`

## Service responsibilities
### Discovery
- `listModels(host, port)` -> `GET /api/tags`
- `listRunningModels(host, port)` -> `GET /api/ps`
- `getVersion(host, port)` -> `GET /api/version`
- `showModel(host, port, model)` -> `POST /api/show`

### Runtime control
- `loadModelExclusive(host, port, model, runtime)`
  - list running models via `/api/ps`
  - unload every running LLM except the target
  - load target with empty chat request
  - pass runtime settings on load attempt:
    - `messages: []`
    - `keep_alive`
    - `options.num_ctx`
    - `options.num_predict`
    - `options.num_thread`
    - `options.num_gpu`
  - verify against the running-model response and live behaviour on the target Ollama version
- `unloadModel(host, port, model)`
  - `POST /api/chat`
  - body: `{ model, messages: [], keep_alive: 0 }`

### Library actions
- `pullModel(host, port, model)` -> `POST /api/pull`
- `deleteModel(host, port, model)` -> `DELETE /api/delete`

## Single-active-LLM rule
Treat only LLM-family models as part of exclusive loading.
- inspect `/api/ps` running entries
- unload other running LLMs before loading the target
- embedding models are not part of the exclusive-LLM rule unless proven necessary later

## Settings persistence
`GET/PUT /api/ollama/settings` should persist PS-owned settings similar to LM Studio:
- `host`
- `port`
- `contextLength`
- `maxTokens`
- `numThread`
- `numGpu`
- `keepAlive`

These settings are PS-managed defaults, not a claim that Ollama persists them server-side.

## Config sync
Create a sibling to LM Studio sync, not a giant branch inside the existing function:
- `syncOllamaModelToOcConfig({ modelId, name, host, port, contextWindow, maxTokens })`

### Sync target
Patch both:
- `~/.openclaw/openclaw.json`
- `~/.openclaw/agents/main/agent/models.json`

### Provider shape
Provider key: `ollama`

Provider values:
- `baseUrl: http://<host>:<port>/v1`
- `api: openai-completions`
- `authHeader: false`

Model entry values:
- `id`
- `name`
- `input: ['text']`
- zero-cost placeholder
- `contextWindow`
- `maxTokens`

## Why sync stays minimal
OpenClaw can consume the selected Ollama model through the `/v1` compatibility layer, but it should not be fed fake persistent metadata for:
- `num_thread`
- `num_gpu`
- `keep_alive`
- `num_predict` beyond the selected model's max token budget

Those are runtime controls owned by PS's Ollama management path.
