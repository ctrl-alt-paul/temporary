# Phase 2.2 — Bindings and Resolution

## Build

Implement binding creation/editing and deterministic resolution logic.

Resolution must support dimensions like:
- binding type
- department
- stage
- task_type
- runtime_type
- engine_type
- project override if needed

## Files likely involved

- `server/services/osBindingResolver.*`
- `server/services/osBindingService.*`
- `server/repos/osBindingRepo.*`

## Constraints

- keep precedence explicit and testable
- unresolved matches should fail clearly, not silently
- do not cut runtime over yet

## Acceptance criteria

- conflicting bindings resolve predictably
- exact/specific bindings beat generic ones
- bindings are queryable by definition and scope

## Validation

- precedence tests
- ambiguous binding tests
- query/filter tests
