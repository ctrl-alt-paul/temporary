# Task: Implement binding model and resolver

## Stage
build

## Priority
critical

## Depends on
- Phase 1 (schema, repos, basic binding seeding)
- Phase 2 Task 01 (definition/version lifecycle)

## Goal
Implement deterministic binding resolution so the system can tell which definition applies to which scope without relying on scattered implicit rules.

## Background
Phase 1 seeds basic binding associations. This task adds the precedence resolution logic that replaces the implicit assembly rules currently embedded in `orchestratorService.assemblePlaybook()`.

## Build
- implement binding CRUD service layer (`osBindingService`)
- implement `osBindingResolver` with precedence resolution across these scope dimensions (from `../../09-data-model-and-storage.md`):
  - `department_id`
  - `stage`
  - `task_type`
  - `runtime_type`
  - `engine_type`
  - `project_id`
- precedence rule: more specific bindings beat more generic ones
  - task-level > stage-level > department-level > global
  - project-specific > general
- expose clear error paths for ambiguous or unresolved matches
- support binding_type values: `task_execution`, `project_chat`, `ideas_lab`, `market_validation`, `gate`, `manual_work`, `qa`

## Files/areas likely affected
- `server/services/osBindingService.*`
- `server/services/osBindingResolver.*`
- `server/repos/osBindingRepo.*` (extend with query methods for resolution)

## Acceptance criteria
- bindings can be created, queried, updated, and deleted via service layer
- resolver returns the most specific matching definition for a given scope
- ambiguous bindings (two equally specific matches) fail clearly with a descriptive error
- unresolved scopes return null/empty, not a crash
- precedence order is deterministic and test-covered for at least:
  - task_type binding beats department-only binding
  - project-specific binding beats general binding
  - engine-specific binding beats engine-agnostic binding

## Validation required
- precedence resolution tests (multiple specificity levels)
- ambiguity detection tests
- CRUD service tests
- run `npm test` and report results
