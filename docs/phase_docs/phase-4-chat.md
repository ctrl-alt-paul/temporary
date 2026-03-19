# Phase 4: Chat

Build chat interface with agent selection and session management.

## Goals

- [ ] Chat page at `/chat`
- [ ] Agent selector dropdown
- [x] Model/LLM selector (dropdown under agent panel; uses `models.list`, `sessions.patch`)
- [ ] Message input with attachment support (future)
- [ ] Message history display
- [ ] Streaming response display
- [ ] Session resumption from Sessions page
- [ ] New session creation
- [ ] Abort running chat

## Chat Features

- **Agent selector:** Choose which agent to chat with
- **Model selector:** Choose LLM provider/model
- **Session list:** Recent sessions for selected agent
- **Message input:** Text input, Enter to send
- **Message queue:** When the agent is replying, Send enqueues; queued messages send in order when each run finishes. Queue list above input: edit (inline) or remove. See [Key flows](../logic/flows.md#message-queue-chat).
- **Response streaming:** Real-time token display
- **History:** Paginated message history
- **Assistant message stats row:** Under each assistant message: agent name, time (AM/PM), input/output tokens, ctx %, model; ctx in red when ≥100%. Data from chat.history (usage, model) and session contextTokens.
- **Markdown rendering:** Assistant text uses `marked` (GFM, tables, code blocks). Internal tags (`<think>`, `<final>`, `<relevant_memories>`) stripped via `shared/text` + `ui/markdown`. See [OpenClaw](../openclaw/communication.md).

## Components

```
src/components/features/chat/
├── ChatInterface.tsx
├── AgentSelector.tsx
├── ModelSelector.tsx
├── MessageList.tsx
├── MessageBubble.tsx
├── MessageInput.tsx
├── SessionPicker.tsx
└── StreamingResponse.tsx
```

## State

- `selectedAgent`: Current agent ID
- `selectedSession`: Current session key
- `effectiveModel`: Derived (session.model ?? agent.defaultModel ?? first model id); displayed in model dropdown; changes via `sessions.patch`
- `currentSession`: Resolved session object from sessions list (or null for new session)
- `messages`: Chat message array
- `isStreaming`: Loading state
