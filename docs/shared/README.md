# Shared

Cross-cutting code used by multiple features: hooks, utilities, and text formatting.

## Contents

- [Hooks](./hooks.md) — `useGatewayStatus`, `useMediaQuery` / `useIsDesktop`
- **lib/utils** — `cn()` (classnames merge), used by components
- **shared/text** — OpenClaw-adapted text pipeline: `code-regions`, `reasoning-tags`, `assistant-visible-text` (strips `<think>`, `<final>`, `<relevant_memories>` outside code)
