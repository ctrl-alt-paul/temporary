# Phase 1.3 — Read-only APIs

## Build

Create read-only APIs for:
- inventory summary
- definitions list/detail
- bindings list for a definition
- contracts list/detail

These APIs are inspection-only in Phase 1.

## Files likely involved

- `server/routes/osInventory.*`
- `server/services/osInventoryQueryService.*`
- request/response mappers under small route helpers

## Constraints

- no mutation endpoints in this phase
- no UI coupling to legacy tables
- response shape should match `../../10-api-surface.md`

## Acceptance criteria

- APIs return seeded inventory correctly
- list/detail filtering works for type/domain/status/search where applicable
- contract detail is inspectable

## Validation

- route tests
- service tests
- filtering tests
