# Validation / Playbooks / Prompts OS

Indexed spec set for unifying Project Studio's playbooks, prompts, validation, evidence, and governance rules into a manageable operating system.

## Docs

| File | Purpose |
|---|---|
| [01-system-inventory.md](./01-system-inventory.md) | Complete inventory of current playbook, prompt, validation, evidence, engine, and governance systems |
| [02-target-operating-model.md](./02-target-operating-model.md) | Concrete target model for a unified, manageable Playbooks + Prompts + Validation OS |
| [03-phase-1-inventory-and-foundations.md](./03-phase-1-inventory-and-foundations.md) | Phase 1: freeze contracts, add inventory tables/models, no behaviour change |
| [04-phase-2-definition-layer.md](./04-phase-2-definition-layer.md) | Phase 2: centralise editable definitions for playbooks, prompts, validation, and parser contracts |
| [05-phase-3-evidence-and-validation-runtime.md](./05-phase-3-evidence-and-validation-runtime.md) | Phase 3: unify attempt/evidence capture and validation execution across engines |
| [06-phase-4-management-ui.md](./06-phase-4-management-ui.md) | Phase 4: CEO-facing management UI with read-only, draft, diff, and publish flows |
| [07-parser-marker-contracts.md](./07-parser-marker-contracts.md) | Detailed reference for every parser/marker contract in the system (fragility map) |
| [08-cutover-ordering.md](./08-cutover-ordering.md) | Subsystem-by-subsystem cutover ordering with feature toggles and rollback plan |
| [09-data-model-and-storage.md](./09-data-model-and-storage.md) | Concrete entities, relationships, storage rules, and migration mapping for the new OS |
| [10-api-surface.md](./10-api-surface.md) | Backend API surface for inventory, definitions, evidence, AI review, publish, and migration |
| [11-phase-5-migration-and-cutover.md](./11-phase-5-migration-and-cutover.md) | Phase 5: migration tooling, backfill, feature toggles, and runtime cutover execution |

## Scope

This doc set covers:
- markdown playbooks (6 departments × 2-4 modules each)
- prompt builders and prompt-like service logic (10 prompt systems)
- validation systems (task completion, gate, market, QA, discovery)
- attempt/session/evidence capture across 3 engines + manual work + scheduled jobs
- parser markers / hidden contracts (11 distinct contracts)
- extraction systems (canvas:extract, ps:extract, structured response schema)
- deliverable review side effects and approval chains
- stage settings, model resolution cascade, and governance rules
- discovery / proposal / idea / project validation flows
- engine abstraction layer and gateway communication
- LM Studio integration

## Notes

- Written as small, implementation-usable docs to avoid agent drift.
- Follows the coding standards and AGENTS rules: no mega-docs, clear boundaries, phased rollout.
- Based on manual repo mapping plus Claude analysis cross-check, verified against actual files.
- Phase docs enumerate specific systems rather than using abstract descriptions.
- Cutover ordering provides subsystem-by-subsystem migration with rollback strategy.
