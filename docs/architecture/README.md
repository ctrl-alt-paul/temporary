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
│  ├── AgentService, SessionService, CronService          │
│  └── LogService, MemoryService                         │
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
├── components/          # Reusable UI components
│   ├── ui/            # Primitive components (Button, Card, Modal)
│   ├── layout/        # Layout components (Sidebar, Header)
│   └── features/      # Feature-specific components
├── pages/             # Route pages
├── services/          # Business logic & gateway communication
├── hooks/             # Custom React hooks
├── stores/            # React Context / state
├── types/             # TypeScript interfaces
├── utils/             # Helpers
├── theme/             # Design tokens
└── App.tsx            # Entry point
```

## Data Flow

1. Page calls service method
2. Service communicates with Gateway via WebSocket
3. Service returns typed data
4. Page renders via components
5. React Query caches results

## See Also

- [UI Architecture](./ui/README.md)
- [API Communication](./api/README.md)
- [Services](./services/README.md)
