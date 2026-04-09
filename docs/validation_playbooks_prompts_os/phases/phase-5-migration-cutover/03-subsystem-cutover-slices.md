# Phase 5.3 — Subsystem Cutover Slices

## Build

Execute cutover slices in the order defined by `../../08-cutover-ordering.md`.

Each slice task must include:
- target toggle
- exact code paths affected
- smoke checks before ON
- smoke checks after ON
- rollback steps
- evidence that old behaviour resumes when OFF

## Constraints

- one slice at a time
- do not merge multiple high-risk slices together
- document completion of each slice before starting the next

## Acceptance criteria

- each slice is independently reversible
- each slice has monitoring evidence
- no silent cutovers

## Validation

- slice-specific tests/checklists
- rollback verification
