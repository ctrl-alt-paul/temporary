# Engineering — Scaffolding Task

First task on every project. Sets up the foundation.

## Process
1. Create project directory structure (folders, config, entry points)
2. Install dependencies and configure build toolchain (if applicable)
3. Set up test framework with a passing placeholder test
4. Establish coding patterns — document in `docs/architecture/CURRENT.md`
5. Write a minimal running entry point (proves the stack works)
6. Verify: build/dev command works, placeholder test passes

## Static Projects (Multi-File)
- Create separate files: HTML (structure), CSS (styling), JS (logic)
- HTML links CSS via `<link>` and JS via `<script src>`
- CSS must use custom properties for design tokens (`--color-*`, `--spacing-*`, etc.)
- JS should be modular with clear function separation
- If multiple JS files needed (e.g. game.js + audio.js), create them separately
- Never create a monolithic single-file project

## Multi-Service Projects
- Create separate directories per service (e.g. `backend/`, `frontend/`)
- Each service gets its own `package.json`, `tests/`, and entry point
- Shared types/constants go in a `shared/` directory at project root
- Architecture doc must document service boundaries and how they communicate

## Documentation Structure
Create `docs/architecture/CURRENT.md` using this template:
```markdown
# Architecture — {project name}
## Overview — what this project is
## Tech Stack — what's used and why
## File Structure — directory tree with annotations
## Patterns — naming, error handling, component structure, state management
## Data Flow — how data moves through the system
## Key Decisions — why things are the way they are
## Integration Points — interfaces between modules, data shapes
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
