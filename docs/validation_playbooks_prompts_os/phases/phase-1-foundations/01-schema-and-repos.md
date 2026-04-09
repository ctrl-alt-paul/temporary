# Phase 1.1 — Schema and Repos

## Build

Create the foundational persistence and access layer for:
- `os_definitions`
- `os_definition_versions`
- `os_bindings`
- `os_parser_contracts`
- `os_attempts` (read-only seed target only in this phase)
- `os_artifacts` (read-only seed target only in this phase)
- `os_validation_results` (read-only seed target only in this phase)

Create small repo modules for these tables.

## Files likely involved

- `server/db/migrations/*`
- `server/repos/osDefinitionRepo.*`
- `server/repos/osBindingRepo.*`
- `server/repos/osContractRepo.*`
- `server/repos/osAttemptRepo.*`
- `server/repos/osArtifactRepo.*`
- `server/repos/osValidationResultRepo.*`

## Constraints

- additive only
- do not wire into runtime behaviour yet
- keep repo methods narrow and typed by purpose
- do not create one mega repo

## Acceptance criteria

- migrations apply cleanly
- repos support create/list/get operations needed by importer and read-only APIs
- no existing runtime code path depends on these tables yet

## Validation

- migration tests
- repo CRUD tests
- schema constraints/index tests where applicable
