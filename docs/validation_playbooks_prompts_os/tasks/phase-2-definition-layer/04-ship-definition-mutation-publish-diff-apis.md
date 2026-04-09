# Task: Ship definition mutation, publish, and diff APIs

## Stage
build

## Priority
high

## Depends on
- Phase 2 Task 01 (definition/version lifecycle services)
- Phase 2 Task 02 (binding model and resolver)
- Phase 2 Task 03 (parser contract definition support)
- Phase 1 Task 03 (read-only APIs exist — this task adds the mutating counterparts)

## Goal
Expose controlled mutation APIs for managed definitions so later UI work can create drafts, edit them, compare versions, and publish safely.

## Build
Add mutating endpoints aligned with `../../10-api-surface.md`:

### Definition drafts
- `POST /api/os/definitions` — create new managed definition
- `POST /api/os/definitions/:id/versions` — create draft version
- `PATCH /api/os/definition-versions/:versionId` — edit draft content/metadata

### Bindings
- `POST /api/os/definitions/:id/bindings` — create binding
- `PATCH /api/os/bindings/:bindingId` — edit binding
- `DELETE /api/os/bindings/:bindingId` — remove binding

### Publish lifecycle
- `POST /api/os/definition-versions/:versionId/publish` — promote draft to published
- `POST /api/os/definitions/:id/archive` — archive definition

### Diff
- `GET /api/os/definition-versions/:versionId/diff?against=published` — renderable diff payload

### AI review (backend only, UI is Phase 4 Task 04)
- `POST /api/os/definitions/:id/ai-review` — returns structured recommendations
- `POST /api/os/definitions/:id/ai-draft` — creates draft from approved suggestions

Keep route modules thin and delegate to services (`osDefinitionService`, `osVersionService`, `osPublishService`, `osDiffService`).

## Files/areas likely affected
- `server/routes/osDefinitions.*`
- `server/services/osPublishService.*`
- `server/services/osDiffService.*`

## Acceptance criteria
- all endpoints above return correct responses
- draft and publish behaviour is test-covered
- publish rejects stale version attempts (concurrent edit protection)
- diff payload is structured and usable by future UI (supports both markdown and JSON content)
- AI review returns recommendations, not direct mutations
- error responses use structured shape (code, message, details, retryable) per `../../10-api-surface.md`

## Validation required
- route tests for each endpoint (happy path + error cases)
- publish conflict tests
- diff rendering tests (markdown diff, JSON diff)
- AI review/draft flow tests
- run `npm test` and report results
