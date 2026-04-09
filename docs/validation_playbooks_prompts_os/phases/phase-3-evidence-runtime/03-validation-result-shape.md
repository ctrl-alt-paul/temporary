# Phase 3.3 — Validation Result Shape

## Build

Implement structured validation result records with:
- status
- classification
- alignment score
- confidence score
- deviations
- missing evidence
- recommended action

## Constraints

- support multiple validations per attempt
- store both machine-usable and human-readable fields

## Acceptance criteria

- validation results can be created and linked to attempts
- drift classification is queryable

## Validation

- serialization tests
- classification tests
