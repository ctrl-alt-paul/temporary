# Task: Build read-only Playbooks library and detail UI

## Stage
build

## Priority
high

## Depends on
- Phase 1 Task 03 (read-only inventory APIs must exist)
- Phase 2 Task 04 (definition/version/binding APIs available)

## Goal
Create the first user-facing Playbooks experience as a read-only management surface for browsing definitions and inspecting their overview, bindings, and versions.

## Background
Reference spec: `../../06-phase-4-management-ui.md`. Wireframes: `docs/project-studio/playbooks/wireframes/`.

## Build

### Library page (`src/features/playbooks/PlaybooksLibraryPage.tsx`)
- filterable definition cards with type icon, title, domain badge, health indicator
- type filter: playbook | prompt | validation | parser_contract
- domain filter: engineering, product, design, qa, ops, marketing, ideas, project_chat, discovery, system
- status filter: draft, published, archived
- text search by title/key

### Detail page (`src/features/playbooks/DefinitionDetailPage.tsx`)
Tabbed view with:
- **Overview tab** — definition metadata, published version content (rendered markdown or formatted JSON), quick stats (total attempts, pass rate, last used, last published)
- **Bindings tab** — list of all bindings with dimensions shown (department, stage, task_type, runtime_type, engine). Read-only in this task.
- **Versions tab** — version history with change summaries, published_at timestamps

### Reusable components (per spec)
- `DefinitionCard` — card with type icon, title, domain badge, health indicator
- `BindingRow` — binding scope display
- `AttemptRow` — expandable row for attempt detail (used in later tasks)

### Frontend service layer
- typed API client for `GET /api/os/definitions`, `GET /api/os/definitions/:id`, `GET /api/os/definitions/:id/bindings`, `GET /api/os/definitions/:id/versions`
- add route registration for `/playbooks` and `/playbooks/:id`

## Files/areas likely affected
- `src/features/playbooks/` (new directory)
- `src/services/OsDefinitionService.ts` (new typed service)
- route registration in app router

## Acceptance criteria
- user can browse definitions by type, domain, and status
- user can search definitions by title/key
- user can open a detail page and inspect overview, bindings, and versions tabs
- definition content renders as markdown (playbooks/prompts) or formatted JSON (validation/contracts)
- version history shows change summaries and publish timestamps
- UI is responsive and visually aligned with PS standards
- no mutation affordances exposed in this task (read-only)

## Out of scope
- no evidence or validation tabs (Task 02)
- no draft editing (Task 03)
- no AI review (Task 04)
- no binding editing (Task 03)

## Validation required
- component rendering tests (library page, detail page, reusable components)
- API integration tests (service layer calls correct endpoints)
- filter/search interaction tests
- run frontend validation commands and report results
