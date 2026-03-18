# Testing

How tests are set up and where they live. Use this to run tests and to add tests for app logic, flows, and OpenClaw communication.

## Purpose

- **Unit tests** for pure logic (e.g. date formatting, URL helpers, `cn()`).
- **Integration-style tests** for flows (e.g. gateway RPC request/response, message handling) using mocks (no real WebSocket).
- **Component tests** for UI behaviour with React Testing Library.

## Contents

- [Running tests](./running.md) — npm scripts, watch vs single run, coverage
- Test code: `tests/` (e.g. `setup.test.ts`, `chat.test.ts` for send-vs-enqueue and `getEffectiveModel`, `session.test.ts` for `patchSession`) and optionally `src/**/*.test.{ts,tsx}` (colocated)

## Stack

- **Vitest** — test runner (Vite-native, same config and `@/` alias)
- **jsdom** — browser-like environment
- **React Testing Library** + **@testing-library/jest-dom** — component tests and DOM matchers
- **@testing-library/user-event** — user interaction in tests

## Where to add tests

- **Central:** `tests/` (e.g. `tests/unit/dateTimeFormat.test.ts`, `tests/services/gateway.test.ts`).
- **Colocated:** next to source (e.g. `src/services/dateTimeFormat.test.ts`).

Both are included via `vite.config.ts` `test.include`. Prefer one style and stick to it.
