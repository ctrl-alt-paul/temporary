# Phase 1.2 — Inventory Importer

## Build

Create importer/services that scan current sources and seed inventory records for:
- playbook modules
- prompt systems
- validation systems
- parser contracts
- work queue / scheduler systems
- evidence sources metadata

## Files likely involved

- `server/services/osInventoryService.*`
- `server/services/osInventoryImporter.*`
- `server/services/osBindingResolver.*`
- small helpers under `server/services/os-import/`

## Inputs to cover

- `docs/project-studio/playbooks/**`
- `server/prompts/**`
- `server/services/**`
- parser contracts from parent contract doc and real code scan points
- scheduler/work queue service references

## Constraints

- importer must be idempotent
- importer should record source metadata and discovery path
- do not guess missing bindings silently; log unresolved cases clearly

## Acceptance criteria

- all known playbook modules are seeded
- all known prompt systems are seeded
- all known parser contracts are seeded
- all known validation systems are seeded
- scheduler/work queue systems are represented

## Validation

- importer coverage tests against known current set
- idempotency test
- unresolved-source logging test
