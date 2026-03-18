# Running tests

## Commands

| Script | Description |
|--------|--------------|
| `npm run test` | Vitest in watch mode (re-runs on file changes) |
| `npm run test:run` | Single run, no watch (e.g. CI, pre-commit) |

## Setup

- **Config:** `vite.config.ts` → `test` block (globals, jsdom, `tests/setup.ts`, include patterns).
- **Setup file:** `tests/setup.ts` — imports `@testing-library/jest-dom` so matchers like `toBeInTheDocument()` are available.

## What gets run

Vitest discovers:

- `tests/**/*.test.{ts,tsx}`
- `src/**/*.test.{ts,tsx}`

Run a subset by path, e.g. `npm run test -- tests/unit` or `npm run test:run -- src/services/dateTimeFormat`.
