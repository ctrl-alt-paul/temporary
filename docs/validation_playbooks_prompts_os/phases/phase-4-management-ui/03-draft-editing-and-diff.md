# Phase 4.3 — Draft Editing and Diff

## Build

Add:
- draft creation from published version
- inline editing for markdown/text definitions
- structured editing for validation/contracts where appropriate
- diff viewer against published version

## Constraints

- still no direct publish from inline save
- preserve draft autosave or explicit save behaviour clearly
- validation/contract editing should prefer form-backed editing over raw JSON where practical later; v1 may be structured JSON editor

## Acceptance criteria

- a draft can be created and edited without affecting published runtime
- diff is visible before publish

## Validation

- edit-state tests
- diff tests
- draft persistence tests
