# Phase 3.2 — Engine Normalisers

## Build

Normalisers for:
- OpenClaw attempts
- Claude CLI attempts
- Cursor attempts
- scan/discovery runs
- scheduled job runs
- project chat sessions

## Constraints

- preserve best available evidence per engine
- do not require transcript parity from Cursor
- map legacy data into canonical shape incrementally

## Acceptance criteria

- OC and Claude CLI evidence map cleanly
- Cursor gaps are explicitly documented in code and tests
- scheduled job runs create canonical evidence rows

## Validation

- per-engine normalisation tests
- legacy mapping tests
