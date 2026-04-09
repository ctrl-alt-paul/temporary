# Task: Add evidence and validation views

## Stage
build

## Priority
high

## Depends on
- Phase 4 Task 01 (library and detail UI must exist)
- Phase 3 (evidence/validation APIs must exist — `GET /api/os/definitions/:id/attempts`, `GET /api/os/definitions/:id/validation-summary`)

## Goal
Extend the Playbooks detail experience so each definition can show linked attempts, artifacts, validation summaries, and drift classification clearly.

## Background
Reference spec: `../../06-phase-4-management-ui.md` (Evidence tab and Validation tab sections).

## Build

### Evidence tab (on DefinitionDetailPage)
- recent attempts linked to this definition
- per-attempt row: status, engine, model, cost, timestamp
- expandable rows showing artifacts and validation results
- filter by engine, status, date range

### Validation tab (on DefinitionDetailPage)
- aggregate validation outcomes: pass/fail/partial rates over time
- drift classification breakdown: playbook_gap, validation_gap, prompt_gap, execution_issue, infra_issue
- recent failures with evidence links

### Reusable components
- `AttemptRow` — expandable row for attempt detail with artifact list (if not already created in Task 01)
- `ValidationSummaryChart` — pass/fail/partial breakdown over time
- `DriftClassificationBadge` — coloured badge per drift type

### Frontend service layer extensions
- typed API client for `GET /api/os/definitions/:id/attempts`, `GET /api/os/definitions/:id/validation-summary`, `GET /api/os/artifacts/:id`

## Files/areas likely affected
- `src/features/playbooks/` (extend detail page with new tabs)
- `src/services/OsDefinitionService.ts` (extend with evidence/validation endpoints)

## Acceptance criteria
- linked attempts are visible for a definition with engine/status/cost detail
- attempt rows expand to show artifacts
- linked validation outcomes are visible with pass/fail/partial rates
- drift classification breakdown is understandable at a glance
- filters work (engine, status, date range)

## Validation required
- data mapping tests (API response → component props)
- rendering tests (evidence tab, validation tab, chart, badges)
- filter interaction tests
- run frontend validation commands and report results
