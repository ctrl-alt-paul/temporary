# Phase 3, Frontend Tab and UX

## New frontend files
- `src/services/OllamaService.ts`
- `src/features/settings/OllamaSettingsTab.tsx`

## Wiring
Update `src/features/settings/SettingsPage.tsx`:
- add `Ollama` tab trigger
- add `OllamaSettingsTab` content
- keep it parallel to `LMStudioSettingsTab`

## Frontend client shape
Mirror the LM Studio client pattern.

### Types
- `OllamaModel`
- `OllamaRunningModel`
- `OllamaSettings`
- `OllamaShowResult`
- `OllamaLoadResult`

### Calls
- `getOllamaSettings()`
- `saveOllamaSettings()`
- `listOllamaModels(host, port)`
- `listOllamaRunning(host, port)`
- `getOllamaVersion(host, port)`
- `showOllamaModel(host, port, model)`
- `loadOllamaModel(params)`
- `unloadOllamaModel(params)`
- `pullOllamaModel(params)`
- `deleteOllamaModel(params)`

## Tab sections
### Connection
Fields:
- Host
- Port

Display:
- connected/disconnected state
- Ollama version
- installed model count
- running model count

Actions:
- refresh
- test connection

### Active model
Display the single active LLM if one is loaded by the tab workflow.

Show:
- model name
- loaded/running badge
- context and runtime settings currently being applied
- keep alive value

Actions:
- unload

### Model library
List installed models from `/api/tags`.

Per model show:
- name
- size
- family/families when available
- parameter size
- quantization
- modified time if available

Per model actions:
- load
- inspect
- sync to OpenClaw
- delete

### Runtime settings
Fields:
- Context length
- Max output tokens
- CPU threads
- GPU layers
- Keep alive

Behaviour:
- settings are saved in PS
- same settings are passed on load
- same settings are reused for PS-managed direct Ollama chat calls if added later

### Pull model
Field:
- model id, for example `gemma3:27b`

Action:
- pull

## UX notes
- Keep the UX close to LM Studio for operator familiarity.
- Label the runtime settings clearly as applied on load/runtime, not magically persisted in Ollama.
- If a load is triggered, make it explicit that other loaded LLMs will be unloaded first.
