# Task: Add draft editing and diff flow

## Stage
build

## Priority
high

## Depends on
- Phase 4 Task 01 (detail UI must exist)
- Phase 2 Task 04 (mutation/publish/diff APIs must exist — `POST /api/os/definitions/:id/versions`, `PATCH /api/os/definition-versions/:versionId`, `GET /api/os/definition-versions/:versionId/diff?against=published`, `POST /api/os/definition-versions/:versionId/publish`)

## Goal
Allow managed definitions to be edited safely through draft versions with clear diff review before publish.

## Background
Reference spec: `../../06-phase-4-management-ui.md` (Draft/edit flow section). UI rollout order: read-only → draft editing → diff/review → publish. This task adds steps 2-4.

## Build

### Draft creation and editing
- "Edit" button on published definition creates a new draft version (copy of current published content)
- inline markdown editor for playbooks and prompts (`ContentEditor` component)
- structured form editor for validation definitions and parser contracts where practical
- save draft without publishing (auto-save or explicit save)

### Diff review
- `VersionDiffViewer` component — side-by-side or unified diff with syntax highlighting
- diff fetched from `GET /api/os/definition-versions/:versionId/diff?against=published`
- diff visible before publish action

### Publish flow
- explicit "Publish" button with confirmation dialog
- calls `POST /api/os/definition-versions/:versionId/publish`
- after publish: detail page refreshes to show new published version

### Binding editing
- add/edit/remove bindings from the Bindings tab
- calls `POST/PATCH/DELETE /api/os/bindings/:bindingId`

### Reusable components
- `ContentEditor` — markdown editor (playbook/prompt) or structured JSON editor (validation/contract)
- `VersionDiffViewer` — side-by-side or unified diff with syntax highlighting

## Constraints
- do not publish automatically on save
- preserve clear separation between draft and published state
- draft indicator visible when viewing an unpublished version

## Files/areas likely affected
- `src/features/playbooks/` (extend detail page with edit/diff/publish)
- `src/services/OsDefinitionService.ts` (extend with mutation endpoints)

## Acceptance criteria
- draft can be created from a published definition
- draft content can be edited (markdown for playbooks/prompts, structured for validation/contracts)
- diff is visible between draft and published version before publish
- publish requires explicit confirmation
- published definitions are not affected until publish is confirmed
- bindings can be added, edited, and removed
- draft indicator is visible when viewing an unpublished version

## Validation required
- edit-state tests (draft creation, save, unsaved changes indicator)
- diff rendering tests (markdown diff, JSON diff)
- publish flow tests (confirmation, success, error handling)
- binding CRUD tests
- run frontend validation commands and report results
