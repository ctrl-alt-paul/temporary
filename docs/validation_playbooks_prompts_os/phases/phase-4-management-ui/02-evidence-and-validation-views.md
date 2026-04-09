# Phase 4.2 — Evidence and Validation Views

## Build

Add definition-linked evidence and validation views:
- attempts list
- artifact drilldown
- validation summary
- drift classification display

## Constraints

- read-only in this step
- keep evidence display lazy-loaded if needed
- do not dump raw giant logs by default

## Acceptance criteria

- linked attempts are visible per definition
- validation outcomes are visible per definition
- drift categories are understandable at a glance

## Validation

- data mapping tests
- UI rendering tests
