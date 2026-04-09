# Implementation Task Set

Implementation-ready task docs for the Validation / Playbooks / Prompts OS refactor.

These docs are the execution layer built from:
- the top-level reference/spec docs in `../`
- the execution phase docs in `../phases/`

## Task groups

| Folder | Purpose |
|---|---|
| [phase-1-foundations](./phase-1-foundations/00-index.md) | Schema, repos, inventory importer, read-only APIs |
| [phase-2-definition-layer](./phase-2-definition-layer/00-index.md) | Versioning, bindings, contracts, mutation/publish APIs |
| [phase-3-evidence-runtime](./phase-3-evidence-runtime/00-index.md) | Attempts, artifacts, normalisers, validation executor foundation |
| [phase-4-management-ui](./phase-4-management-ui/00-index.md) | Library/detail UI, evidence views, draft/diff, AI review |
| [phase-5-migration-cutover](./phase-5-migration-cutover/00-index.md) | Seed/backfill, toggles, cutover slices |

## Rules

- Each task doc should be executable by an implementation agent without assuming hidden conversation context.
- Do not combine tasks across folders unless dependencies explicitly require it.
- Every implementation task must add/update relevant tests and run validation commands before handoff.
