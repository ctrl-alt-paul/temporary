# Phase 1, Scope and Decisions

## Goal
Add an `Ollama` settings tab beside `LM Studio` in PS for managing a remote Ollama host, expected default host `192.168.1.10`, default port `11434`.

## Product decisions
- The tab should behave similarly to LM Studio from a PS operator perspective.
- The tab should enforce a single-active-LLM workflow from the tab actions.
- Runtime settings are passed to Ollama on load/chat requests.
- OpenClaw config sync should stay honest and minimal, it should describe the selected model endpoint, not pretend to persist every Ollama runtime knob.

## Integration split
Use two Ollama surfaces:
1. Native Ollama API for management
   - `/api/tags`
   - `/api/ps`
   - `/api/chat`
   - `/api/show`
   - `/api/pull`
   - `/api/delete`
   - `/api/version`
2. OpenAI-compatible `/v1` endpoint for OpenClaw provider sync
   - base URL: `http://<host>:<port>/v1`
   - provider API value: `openai-completions`

## Required runtime settings
These must be available in the tab and passed at runtime:
- context window -> `options.num_ctx`
- max output tokens -> `options.num_predict`
- CPU threads -> `options.num_thread`
- GPU layers -> `options.num_gpu`
- keep alive -> top-level `keep_alive`

## Important nuance
Ollama does not naturally work like LM Studio's "load with persistent config" model. PS will provide a similar UX by:
- unloading other running LLMs before loading the chosen one
- sending selected runtime settings on load calls
- reusing the same runtime settings for direct PS-managed Ollama requests where applicable

## Non-goals for first pass
- no Modelfile editor
- no derived-model creation UI
- no embedding-model management beyond basic visibility
- no pretending that OpenClaw provider config stores Ollama CPU/GPU/runtime options
