# Phase 5.2 — Toggle Infrastructure

## Build

Implement feature toggle storage and service-level access for:
- playbook definition cutover
- contract definition cutover
- validation definition cutover
- gate definition cutover
- prompt definition cutover
- evidence toggles per engine/subsystem
- management UI exposure if needed

## Constraints

- toggle changes should take effect without full app restart if practical
- toggles must be inspectable
- default state should preserve current runtime

## Acceptance criteria

- ON/OFF behaviour is testable per toggle
- legacy runtime remains default until explicit cutover

## Validation

- toggle path tests
- cache invalidation / refresh tests
