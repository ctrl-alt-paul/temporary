# Phase 1 — Foundations

## Objective

Create the read-only foundation for the OS without changing runtime behaviour.

## Execution order

1. [01-schema-and-repos.md](./01-schema-and-repos.md)
2. [02-inventory-importer.md](./02-inventory-importer.md)
3. [03-readonly-apis.md](./03-readonly-apis.md)

## Dependencies

- Read parent docs first:
  - `../../01-system-inventory.md`
  - `../../07-parser-marker-contracts.md`
  - `../../09-data-model-and-storage.md`
  - `../../10-api-surface.md`

## Out of scope

- no runtime cutover
- no prompt replacement
- no validation replacement
- no management UI yet
