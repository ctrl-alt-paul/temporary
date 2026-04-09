# Task: Ship read-only inventory APIs

## Stage
build

## Priority
high

## Depends on
- Phase 1 Task 01 (schema/repos)
- Phase 1 Task 02 (importer — data must exist to serve)

## Goal
Expose the seeded OS inventory through read-only APIs so later UI work and verification can rely on a stable interface instead of legacy table coupling.

## Build
Add read-only endpoints aligned with `../../10-api-surface.md`:
- `GET /api/os/inventory/summary` — counts and top-level health summary
- `GET /api/os/definitions` — filterable list (filters: `type`, `domain`, `status`, `search`)
- `GET /api/os/definitions/:id` — definition metadata + current published version + usage summary
- `GET /api/os/definitions/:id/bindings` — where this definition is used
- `GET /api/os/definitions/:id/versions` — version history
- `GET /api/os/contracts` — parser contract list

Keep route files thin and move logic to query services.

## Files/areas likely affected
- `server/routes/osInventory.*`
- `server/services/osInventoryQueryService.*`
- small response mappers/helpers as needed

## Acceptance criteria
- all endpoints above return seeded inventory data correctly
- definition list supports filtering by type (playbook|prompt|validation|parser_contract), domain, and status
- definition list supports text search by title/key
- definition detail includes published version content and binding count
- contract list returns all 11 seeded contracts with metadata
- response shapes match `../../10-api-surface.md` structure
- error responses use structured error shape (code, message, details)

## Out of scope
- no mutation endpoints (Phase 2 Task 04)
- no evidence/attempt endpoints (Phase 3)
- no frontend page yet (Phase 4)

## Validation required
- route tests for each endpoint (happy path + error cases)
- service/filtering tests (type, domain, status, search)
- run `npm test` and report results
