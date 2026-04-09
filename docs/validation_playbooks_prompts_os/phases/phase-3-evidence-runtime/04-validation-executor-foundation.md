# Phase 3.4 — Validation Executor Foundation

## Build

Create the foundation of `osValidationExecutor` that:
- resolves applicable validation definition
- reads evidence artifacts
- runs mapped checks
- emits structured validation results

## Constraints

- foundation only in this phase
- do not fully replace every legacy validation path yet
- start with adapter-friendly design

## Acceptance criteria

- executor can run a pilot validation definition against canonical evidence
- output shape matches phase 3.3

## Validation

- executor unit tests
- adapter tests using seeded evidence
