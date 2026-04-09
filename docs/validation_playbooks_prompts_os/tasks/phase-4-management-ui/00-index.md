# Phase 4 Tasks — Management UI

## Prerequisites
- Phase 1 Task 03 (read-only APIs)
- Phase 2 Task 04 (mutation/publish/diff APIs)
- Phase 3 (evidence/validation APIs needed for Task 02)

## Task order
1. [01-build-readonly-playbooks-library-and-detail-ui.md](./01-build-readonly-playbooks-library-and-detail-ui.md) — library page + detail page (read-only)
2. [02-add-evidence-and-validation-views.md](./02-add-evidence-and-validation-views.md) — evidence + validation tabs
3. [03-add-draft-editing-and-diff-flow.md](./03-add-draft-editing-and-diff-flow.md) — draft editing + diff + publish
4. [04-add-ai-review-to-draft-flow.md](./04-add-ai-review-to-draft-flow.md) — AI review + draft-from-suggestions

## Dependency rule
UI rollout order: read-only first, then evidence views, then editing, then AI review. Do not expose publish controls before read-only and draft flows are stable.
