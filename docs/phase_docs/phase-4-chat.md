# Phase 4: Chat

Build chat interface with agent selection and session management.

## Goals

- [ ] Chat page at `/chat`
- [ ] Agent selector dropdown
- [ ] Model/LLM selector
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
- `selectedModel`: Current model string
- `currentSession`: Active session key
- `messages`: Chat message array
- `isStreaming`: Loading state
