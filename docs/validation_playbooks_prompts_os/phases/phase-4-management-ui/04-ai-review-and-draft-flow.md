# Phase 4.4 — AI Review and Draft Flow

## Build

Add AI review workflow:
- choose model
- choose scope/evidence window
- request AI review
- show structured recommendations
- create draft from approved suggestions

## Constraints

- AI review must not mutate published definitions directly
- draft creation must remain explicit
- review output must be inspectable and diffable

## Acceptance criteria

- AI review produces structured recommendations
- approved recommendations can generate a draft
- resulting draft can go through normal diff/publish flow

## Validation

- API flow tests
- UI state tests
- failure handling tests
