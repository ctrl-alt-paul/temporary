# Phase 4, Runtime Behaviour and Validation

## Load request shape
Use native Ollama chat API for load-style control.

Example request:
```json
{
  "model": "gemma3:27b",
  "messages": [],
  "keep_alive": "30m",
  "options": {
    "num_ctx": 32768,
    "num_predict": 4096,
    "num_thread": 16,
    "num_gpu": 99
  }
}
```

## Unload request shape
```json
{
  "model": "gemma3:27b",
  "messages": [],
  "keep_alive": 0
}
```

## Validation goals
### Backend
- verify `/api/tags`, `/api/ps`, `/api/version`, `/api/show` calls against a real Ollama host
- verify unload works via `keep_alive: 0`
- verify only one LLM remains loaded after exclusive load
- verify config sync writes correct `ollama` provider entries

### Runtime-settings verification
The docs support runtime `options` on Ollama chat/generate requests. For preload-style empty-message load requests, verify on the target Ollama version that:
- `num_ctx` is honoured
- `num_predict` is honoured on the first real generation after load, or document if it is generation-only
- `num_thread` is honoured
- `num_gpu` is honoured

If empty-message preload does not reliably apply all runtime settings, PS should keep the same operator UX but apply the runtime settings again on the first real PS-managed chat/generation request.

### Frontend
- tab renders without breaking existing settings page
- connection state updates correctly
- installed and running lists refresh correctly
- load/unload/pull/delete actions surface errors cleanly
- saved settings round-trip correctly

### OpenClaw integration
- synced provider uses `/v1`
- `api` remains `openai-completions`
- selected model appears as `ollama/<modelId>` in OpenClaw model references
- PS project default model selection can target the synced Ollama model

## Follow-up phase, optional
If operators want settings to be persistently attached to a model identity, add:
- derived model creation via Modelfile
- `PARAMETER num_ctx`
- `PARAMETER num_predict`
- `PARAMETER num_thread`
- `PARAMETER num_gpu`
- optional `SYSTEM`

That should be a later phase, not bundled into the first tab implementation.
