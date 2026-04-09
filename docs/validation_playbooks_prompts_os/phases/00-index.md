# Execution Phases

These are the implementation-ready phase docs for the Validation / Playbooks / Prompts OS refactor.

Use these for build execution.
Use the parent folder docs for architecture, inventory, contracts, data model, and API reference.

## Phase sets

| Folder | Purpose |
|---|---|
| [phase-1-foundations](./phase-1-foundations/00-index.md) | Inventory schema, repos/services, importer, read-only APIs |
| [phase-2-definition-layer](./phase-2-definition-layer/00-index.md) | Versioned definitions, bindings, contracts, publish/draft lifecycle |
| [phase-3-evidence-runtime](./phase-3-evidence-runtime/00-index.md) | Attempts, artifacts, normalisers, validation executor foundation |
| [phase-4-management-ui](./phase-4-management-ui/00-index.md) | Playbooks management UI, read-only then draft/edit/review flows |
| [phase-5-migration-cutover](./phase-5-migration-cutover/00-index.md) | Seed/backfill/toggles/cutover execution |

## Rules for implementation agents

- Treat each sub-doc as a scoped unit of work.
- Do not skip dependencies listed in the phase index.
- Do not implement future-phase behaviour early.
- Keep files under coding standards limits.
- Add/update tests and run validation for every behaviour/data/API/UI change.
