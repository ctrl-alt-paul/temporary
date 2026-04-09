# Task: Add AI review to draft flow

## Stage
build

## Priority
medium

## Depends on
- Phase 4 Task 03 (draft editing and diff must exist)
- Phase 2 Task 04 (AI review API must exist — `POST /api/os/definitions/:id/ai-review`, `POST /api/os/definitions/:id/ai-draft`)

## Goal
Add AI-assisted review that generates structured recommendations and can create a draft from approved suggestions without mutating published definitions directly.

## Background
Reference spec: `../../06-phase-4-management-ui.md` (AI review workflow section). Wireframe: `docs/project-studio/playbooks/wireframes/playbook-ai-review-wireframe.html`.

## Build

### AI review trigger
- "AI Review" button on definition detail page
- model picker (use existing LM Studio / model registry integration)
- review scope selection: recent evidence, all evidence, specific attempts

### Review request flow
- calls `POST /api/os/definitions/:id/ai-review` with model and scope params
- displays loading state during review
- returns structured recommendations (not direct mutations)

### Recommendation display
- list of recommendations with clear accept/reject affordance per recommendation
- each recommendation shows: what to change, why, supporting evidence reference

### Draft from approved suggestions
- "Apply selected" creates a draft via `POST /api/os/definitions/:id/ai-draft`
- resulting draft enters the normal diff/review/publish flow from Task 03

## Constraints
- AI review must not directly mutate published definitions
- resulting changes must still go through diff/publish flow
- if no recommendations are generated, show a clear "no suggestions" state

## Files/areas likely affected
- `src/features/playbooks/` (AI review panel/modal on detail page)
- `src/services/OsDefinitionService.ts` (extend with ai-review and ai-draft endpoints)

## Acceptance criteria
- AI review can be triggered with model and scope selection
- structured recommendations are displayed with accept/reject controls
- approved suggestions generate a draft version (not a direct publish)
- draft continues through normal diff/review/publish flow
- loading and empty states are handled

## Validation required
- API flow tests (review request, recommendation parsing, draft creation)
- UI state tests (loading, recommendations, empty, error)
- end-to-end flow test: trigger review → approve suggestion → draft created → visible in diff view
- run frontend validation commands and report results
