# Task: Cut over CLI evidence runtime

## Stage
test

## Priority
high

## Depends on
- Phase 5 Task 02 (toggle infrastructure exists)
- Phase 3 Task 01 (attempts/artifacts layer exists)
- Phase 3 Task 02 (CLI normaliser exists)

## Cutover slice
Slice 4 from `../../08-cutover-ordering.md` — Evidence normalisation (CLI engine).

## Toggle
`os_evidence_cli`

## Goal
Enable canonical evidence writing for Claude CLI task and project chat flows behind a feature toggle.

## Build
- modify `server/services/cliTaskRunner.js` post-run path:
  - when `os_evidence_cli` is ON: call CLI normaliser to write `os_attempts` + `os_artifacts` alongside existing `task_run_attempts` storage
  - when OFF: skip canonical writes (current behaviour)
- modify project chat session completion path similarly:
  - write canonical `os_attempts` (source_type=project_chat) + artifacts when ON
- existing storage (`task_run_attempts`, `project_chat_sessions`, `project_chat_messages`, CLI log files) remains unchanged in both toggle states

## Rollback
Set `os_evidence_cli` to OFF. Canonical writes stop. Existing evidence storage untouched. OS artifact records preserved for debugging.

## Acceptance criteria
- CLI task runs produce canonical `os_attempts` + `os_artifacts` records when ON
- project chat sessions produce canonical evidence when ON
- legacy storage remains intact in both toggle states
- toggle OFF stops canonical writes cleanly (no orphaned partial records)

## Validation required
- CLI task evidence write tests (toggle ON: records created, toggle OFF: no records)
- project chat evidence write tests
- legacy storage preservation tests
- run `npm test` and report results
