# Mission Control - Documentation Index

Mission Control is a lightweight, Linear-style dashboard for managing OpenClaw locally.

## Purpose

A premium, fast command centre for monitoring agents, sessions, cron jobs, logs, and more — without the weight of the full Control UI.

## Sections

- [Architecture](./architecture/README.md) — System design, components, data flow
- [UI](./ui/README.md) — Theme system, components, styling
- [API](./api/README.md) — Gateway communication, WebSocket protocol
- [Services](./services/README.md) — Business logic, data services
- [Types](./types/README.md) — Shared contracts and schemas
- [Phase Docs](./phase_docs/README.md) — Development phases and milestones

## Tech Stack

- React + Vite
- TypeScript
- Tailwind CSS
- Framer Motion
- React Router
- React Query
- Lucide React (icons)
- Gateway WebSocket (RPC)

## Gateway

- URL: `wss://openclaw-linux-gui.tail14d082.ts.net/`
- Auth: Token-based (`336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194`)
