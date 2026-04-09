# Phase 3.1 — Attempts and Artifacts

## Build

Implement the canonical attempts and artifact persistence layer.

Must support sources:
- task attempts
- validation runs
- project chat
- idea chat
- scans
- manual work
- gate review
- scheduled jobs

## Constraints

- DB for metadata, filesystem for large artifacts
- no reliance on `/tmp` for durable storage
- evidence must survive task rejection/reset

## Acceptance criteria

- attempts can be created and queried
- artifacts can be linked and retrieved
- filesystem refs remain stable

## Validation

- repo/service tests
- persistence tests
- evidence survival tests
