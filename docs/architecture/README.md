# Architecture

System design and component architecture for Mission Control.

## Overview

```
┌─────────────────────────────────────────────────────────┐
│                    Mission Control                       │
├─────────────────────────────────────────────────────────┤
│  UI Layer (React + Tailwind + Framer Motion)            │
│  ├── Pages (Dashboard, Activity, Chat, Sessions, etc.) │
│  └── Components (Cards, Tables, Modals, Sidebar)        │
├─────────────────────────────────────────────────────────┤
│  Service Layer                                           │
│  ├── GatewayService (WebSocket RPC)                     │
│  ├── AgentService, SessionService, ModelService, CronService │
│  ├── LogService, ChatService, PairingService            │
│  └── PromptsService, AppStateService (HTTP /api)        │
├─────────────────────────────────────────────────────────┤
│  State Layer (React Query + Context)                    │
│  └── Query caches, UI state, auth state                  │
├─────────────────────────────────────────────────────────┤
│  Gateway (OpenClaw) ← WebSocket                         │
│  └── Agents, Sessions, Cron, Logs, Chat                 │
└─────────────────────────────────────────────────────────┘
```

## Core Principles

1. **Lean pages** — Pages orchestrate, components render
2. **Service abstraction** — Business logic lives in services, not components
3. **Centralised theme** — All styling via tokens
4. **Focused files** — One responsibility per file
5. **Responsive shell** — At 768px: desktop uses Sidebar; mobile uses top bar + nav dropdown and defaults to Chat. See [Mobile layout](../ui/mobile-layout.md).

## Folder Structure

```
src/
├── components/     # ui/, layout/, ErrorBoundary
├── pages/          # Route pages
├── services/       # Gateway, Agent, Session, Model, Cron, Log, Chat, Pairing, dateTimeFormat
├── hooks/          # useGatewayStatus, useMediaQuery
├── types/          # TypeScript interfaces
├── lib/            # utils (cn)
├── theme/          # Design tokens
├── shared/         # Cross-feature shared code
│   └── text/       # code-regions, reasoning-tags, assistant-visible-text (OpenClaw pipeline)
├── infra/          # Infrastructure utilities
│   └── format-time/ # format-duration, format-relative, format-datetime
├── ui/             # UI-level format/markdown helpers
│   ├── format.ts   # stripThinkingTags, formatTokens, formatCost, etc.
│   └── markdown.ts # renderAssistantMarkdown (marked + stripThinkingTags)
└── App.tsx
```

## Data Flow

1. Page calls service method
2. Service communicates with Gateway via WebSocket
3. Service returns typed data
4. Page renders via components
5. React Query caches results

## See Also

- [UI](../ui/README.md)
- [API](../api/README.md)
- [Services](../services/README.md)
- [Pages](../pages/README.md)
