# Phase 2.4 — Mutation and Publish APIs

## Build

Add mutation APIs for:
- create definition
- create/edit draft version
- create/edit/delete binding
- publish version
- archive definition
- diff versions

## Files likely involved

- `server/routes/osDefinitions.*`
- `server/services/osPublishService.*`
- `server/services/osDiffService.*`

## Constraints

- publish must require explicit call
- no AI direct mutation in this phase
- do not enable runtime consumption yet

## Acceptance criteria

- mutation routes behave per `../../10-api-surface.md`
- draft and publish flows are test-covered
- diff output is consumable by future UI

## Validation

- route tests
- publish conflict tests
- diff generation tests
