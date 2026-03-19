# Types

Shared TypeScript interfaces in `src/types/index.ts`. Used by services and pages.

## Core

- **AgentIdentity** — name?, emoji?, theme?, avatar? (from gateway agents.list identity)
- **Agent** — id, name, avatar?, status, sessionCount, tokenUsage, lastActiveAt, **defaultModel?**, **identity?** (AgentIdentity; display name from identity.name ?? name ?? id)
- **TokenUsage** — input, output, total
- **Session** — key, agentId, channel, createdAt, updatedAt, status, messageCount, tokenUsage, **contextTokens?**, **model?**, **label?** (writable via sessions.patch), **displayName?** (read-only from gateway)
- **Model** — id, name?, tags? (from gateway models.list; for model selector)
- **CronJob** — id, name, schedule, enabled, lastRun?, nextRun?, status
- **LogEntry** — timestamp, level, subsystem, message, raw?, data?

## Chat

- **MessageUsage** — input, output, totalTokens (per-turn from chat.history assistant messages)
- **ChatMessage** — role, content (ContentBlock[]), timestamp; **usage?**, **model?** (assistant messages from gateway)
- **ContentBlock** — type: `'text' | 'image' | 'tool_call'`; text?, mimeType?, data?; for tool_call: **toolName?, input?, result?**; omitted?, bytes?
- **ChatAttachmentPayload** — mimeType, data (for send)
- **ChatEventPayload** — runId, sessionKey, state (delta|final|aborted|error), message?, errorMessage?, usage?, stopReason?

## Pairing & memory

- **PairingRequest** — id, deviceId, displayName, platform, requestedAt
- **JournalEntry** — id, date, content, agentId?
- **MemoryEntry** — id, key, content, createdAt, agentId?

## Gateway

- **GatewayHealth** — ok, agents, sessions, timestamp
- **GatewayEvent** — event, payload?

## Theme

Design tokens live in `src/theme/tokens.ts`. See [UI theme](../ui/theme.md).
