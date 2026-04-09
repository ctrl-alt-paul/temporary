# API Surface

## Objective

Define the backend API surface for the Playbooks + Prompts + Validation OS so frontend and backend implementation stay aligned.

## Principles

- small, typed route modules
- separate read APIs from mutating/publish APIs
- return version ids and definition ids explicitly
- never apply AI-generated changes without an explicit review/apply call

## Read APIs

### Inventory
- `GET /api/os/inventory/summary`
  - returns counts and top-level health summary
- `GET /api/os/definitions`
  - filters: `type`, `domain`, `status`, `bindingType`, `search`
- `GET /api/os/definitions/:id`
  - definition metadata + current published version + usage summary
- `GET /api/os/definitions/:id/bindings`
  - where used
- `GET /api/os/definitions/:id/versions`
  - version history
- `GET /api/os/contracts`
  - parser contract list
- `GET /api/os/attempts`
  - filters by source/project/engine/status
- `GET /api/os/attempts/:id`
  - attempt detail + artifacts + validation results

### Evidence and validation
- `GET /api/os/definitions/:id/validation-summary`
  - aggregate outcomes, drift, recent failures
- `GET /api/os/definitions/:id/attempts`
  - recent attempts related to this definition
- `GET /api/os/artifacts/:id`
  - metadata + excerpt + reference info
- `GET /api/os/validation-results/:id`
  - structured result detail

## Mutating APIs

### Definition drafts
- `POST /api/os/definitions`
  - create new managed definition shell
- `POST /api/os/definitions/:id/versions`
  - create draft version
- `PATCH /api/os/definition-versions/:versionId`
  - edit draft content/metadata
- `POST /api/os/definitions/:id/bindings`
  - create binding
- `PATCH /api/os/bindings/:bindingId`
  - edit binding
- `DELETE /api/os/bindings/:bindingId`
  - remove binding

### Publish lifecycle
- `POST /api/os/definition-versions/:versionId/review`
  - optional validation/review pass before publish
- `POST /api/os/definition-versions/:versionId/publish`
  - promote draft to published
- `POST /api/os/definitions/:id/archive`
  - archive definition

### AI review workflow
- `POST /api/os/definitions/:id/ai-review`
  - inputs: model, review mode, optional evidence scope
  - output: structured recommendations, not direct mutation
- `POST /api/os/definitions/:id/ai-draft`
  - creates a draft version from approved AI suggestions
- `GET /api/os/definition-versions/:versionId/diff?against=published`
  - renderable diff payload

### Migration/admin
- `POST /api/os/admin/seed-inventory`
  - imports current repo/code mappings
- `POST /api/os/admin/seed-definitions`
  - creates definition rows from current playbooks/prompts/contracts
- `POST /api/os/admin/backfill-evidence`
  - normalises existing attempts/deliverables/reports into artifact records

## UI usage expectations

The new Playbooks page should mainly depend on:
- definitions list
- definition detail
- bindings
- validation summary
- attempts linked to definition
- diff endpoint
- AI review/draft endpoints
- publish endpoint

## Error handling

Return structured error shapes:
- `code`
- `message`
- `details`
- `retryable`

Important cases:
- invalid binding scope
- publish conflict
- stale version publish attempt
- unsupported engine evidence request
- missing artifact file/ref

## Suggested backend module boundaries

- `server/routes/osDefinitions.*`
- `server/routes/osAttempts.*`
- `server/routes/osAdmin.*`
- `server/services/osDefinitionService.*`
- `server/services/osReviewService.*`
- `server/services/osEvidenceService.*`
- `server/services/osPublishService.*`

## Non-goals for v1

- do not replace all existing endpoints immediately
- do not expose raw filesystem paths directly to UI when avoidable
- do not couple UI directly to current legacy table shapes
