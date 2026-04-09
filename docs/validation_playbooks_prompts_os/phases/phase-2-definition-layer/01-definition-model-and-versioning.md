# Phase 2.1 — Definition Model and Versioning

## Build

Implement draft/published/archive lifecycle for definitions and versions.

Must support:
- playbook definitions
- prompt definitions
- validation definitions
- parser contract definitions

## Files likely involved

- repos/services created in Phase 1
- `server/services/osDefinitionService.*`
- `server/services/osVersionService.*`

## Constraints

- published versions immutable
- draft edits must not affect runtime
- archive must preserve audit history

## Acceptance criteria

- create definition shell
- create draft version
- update draft version
- publish draft version
- archive definition

## Validation

- lifecycle tests
- draft/published separation tests
