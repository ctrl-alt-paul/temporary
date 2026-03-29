# Engineering — Scaffolding Task

First task on every project. Creates **structure and interfaces only** — no feature implementation.

## ⚠️ Critical Rule: Stubs Only

**Do NOT implement feature logic.** Scaffolding creates the skeleton that feature tasks build on.

- Function/method bodies: `throw new Error('Not implemented')` or empty with a `// TODO` comment
- Classes: define the interface (constructor, method signatures, properties) — no working logic
- Config, build setup, and infrastructure: these CAN be fully implemented (they're not features)
- Entry point: minimal — proves the stack runs, does not implement any user-facing behaviour
- Test placeholder: one passing test that imports modules and verifies they load

**Why:** Feature tasks need a clear contract to implement against. If scaffolding implements features, feature tasks have nothing to do or build on inconsistent partial work.

## Process
1. Create project directory structure (folders, config, entry points)
2. Install dependencies and configure build toolchain (if applicable)
3. Create all module files with **interfaces/stubs only** (see rule above)
4. Establish coding patterns — document in `docs/architecture/CURRENT.md`
5. Write a minimal running entry point (proves the stack works — no feature logic)
6. Set up test framework with a passing placeholder test
7. Verify: build/dev command works, placeholder test passes

## What "Stubs Only" Looks Like

### Static project (JS):
```js
// js/snake.js — Snake entity (STUB)
'use strict';
class Snake {
  constructor() { this.segments = []; this.direction = { x: 1, y: 0 }; }
  reset() { /* TODO: implement in feature task */ }
  move() { throw new Error('Not implemented'); }
  grow() { throw new Error('Not implemented'); }
  checkSelfCollision() { throw new Error('Not implemented'); }
}
```

### Service project (Node):
```js
// src/routes/users.js — User routes (STUB)
export function registerUserRoutes(app) {
  app.get('/api/users', (req, res) => { res.status(501).json({ error: 'Not implemented' }); });
  app.post('/api/users', (req, res) => { res.status(501).json({ error: 'Not implemented' }); });
}
```

## Static Projects (Multi-File)
- Create separate files: HTML (structure), CSS (design tokens + base styles), JS (module stubs)
- HTML links CSS via `<link>` and JS via `<script src>`
- CSS: define custom properties from design system (`--color-*`, `--spacing-*`, etc.), base layout
- JS: create all planned modules with class/function stubs — no feature logic
- If multiple JS files needed, create them separately with clear module boundaries

## Multi-Service Projects
- Create separate directories per service (e.g. `backend/`, `frontend/`)
- Each service gets its own `package.json`, `tests/`, and entry point
- Shared types/constants go in a `shared/` directory at project root
- Architecture doc must document service boundaries and how they communicate
- Route files, middleware, database schema: define interfaces, not implementations

## File Creation Guidelines
- Scaffolding creates the **planned** file structure from the spec
- Feature tasks may create additional files as needed during implementation (helpers, sub-modules, tests)
- Scaffolding does NOT need to predict every file — just the known architecture

## Documentation Structure
Create `docs/architecture/CURRENT.md` using this template:
```markdown
# Architecture — {project name}
## Overview — what this project is
## Tech Stack — what's used and why
## File Structure — directory tree with annotations
## Module Interfaces — what each module exports, function signatures, data shapes
## Patterns — naming, error handling, component structure, state management
## Data Flow — how data moves through the system
## Key Decisions — why things are the way they are
## Test Strategy — framework, how to run, what's covered
```

Create doc subfolders as the project needs them:
- `docs/api/` — API endpoints, request/response shapes
- `docs/backend/` — server logic, middleware, database schema
- `docs/engine/` — core logic, algorithms, game loops
- `docs/services/` — service layer, integrations
- `docs/ui/` — component catalogue, page layouts, navigation
- `docs/shared/` — shared utilities, constants, types
- `docs/types/` — type definitions, interfaces, data models

Format: concise markdown. Document the WHY and the SHAPE, not implementation detail.
