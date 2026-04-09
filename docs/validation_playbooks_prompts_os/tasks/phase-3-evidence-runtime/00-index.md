# Phase 3 Tasks — Evidence Runtime

## Prerequisites
- Phase 1 complete (definition schema exists)
- Phase 2 complete (definition lifecycle, bindings, and binding resolver work)

## Task order
1. [01-create-canonical-attempts-and-artifacts-layer.md](./01-create-canonical-attempts-and-artifacts-layer.md) — schema + repos for os_attempts and os_artifacts
2. [02-implement-engine-and-source-normalisers.md](./02-implement-engine-and-source-normalisers.md) — per-engine evidence normalisers
3. [03-implement-structured-validation-result-layer.md](./03-implement-structured-validation-result-layer.md) — schema + repo for os_validation_results
4. [04-build-validation-executor-foundation.md](./04-build-validation-executor-foundation.md) — definition-driven validation executor

## Dependency rule
Task 01 creates the evidence tables. Tasks 02 and 03 can run in parallel after Task 01. Task 04 depends on all three.
