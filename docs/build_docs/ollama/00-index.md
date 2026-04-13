# Ollama Integration Docs

Concise phased docs for adding an Ollama settings tab to Project Studio.

## Phases
- [01-scope-and-decisions.md](./01-scope-and-decisions.md)
- [02-backend-api-and-config-sync.md](./02-backend-api-and-config-sync.md)
- [03-frontend-tab-and-ux.md](./03-frontend-tab-and-ux.md)
- [04-runtime-behaviour-and-validation.md](./04-runtime-behaviour-and-validation.md)

## Outcome
Add a remote Ollama management tab that behaves similarly to LM Studio in PS:
- connect to remote host
- list models
- allow only one loaded LLM at a time from the tab workflow
- pass runtime settings on load/chat requests
- sync the selected model into OpenClaw config via Ollama's OpenAI-compatible `/v1` endpoint
