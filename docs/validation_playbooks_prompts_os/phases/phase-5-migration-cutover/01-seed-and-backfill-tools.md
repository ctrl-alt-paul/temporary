# Phase 5.1 — Seed and Backfill Tools

## Build

Implement the actual seed/backfill tools for:
- inventory seed
- definition seed
- evidence backfill

## Constraints

- tools must be idempotent
- tools must emit clear summaries and failures
- do not silently skip incompatible rows without reporting

## Acceptance criteria

- tools can be run repeatedly without duplication
- backfilled evidence links correctly
- seed output can be diff-checked against source content

## Validation

- idempotency tests
- dry-run/reporting tests
