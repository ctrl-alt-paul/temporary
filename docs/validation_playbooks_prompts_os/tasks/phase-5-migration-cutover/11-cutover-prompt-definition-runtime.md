# Task: Cut over prompt definition runtime

## Stage
test

## Priority
critical

## Depends on
- Phase 4 complete (management UI exists for inspection and editing before prompt cutover)
- Phase 5 Task 01 (seed tool has run — prompt definitions exist)
- Phase 5 Task 02 (toggle infrastructure)

## Cutover slice
Slice 11 from `../../08-cutover-ordering.md` — Prompt definition cutover. This is the highest-risk slice because prompts drive all agent behaviour.

## Toggle
`os_prompt_definitions`

## Goal
Switch prompt builders to published prompt definitions behind a feature toggle after management UI exists for inspection and editing.

## Build
- modify prompt builders in `server/prompts/taskPromptBuilder.js`:
  - `buildEngineeringPrompt()` — when ON: read template from published prompt definition, inject parameters
  - `buildStandardPrompt()` — when ON: same
  - `buildCliTaskPrompt()` — when ON: same (preserve CLI-specific TASK_COMPLETE stripping)
- modify `server/prompts/projectChatPromptBuilder.js` — when ON: read system prompt from definition
- modify `server/prompts/ideasLabPromptBuilder.js` — when ON: read system prompt from definition
- when OFF: all builders use current hardcoded template functions (unchanged)

## Risk mitigation
- this slice must not be enabled until management UI (Phase 4) is stable, so prompts can be inspected and edited if issues arise
- initial published prompt definitions must exactly match current hardcoded templates
- recommend staging verification before production toggle

## Rollback
Set `os_prompt_definitions` to OFF. Hardcoded prompt builders resume immediately. This is the most important rollback path to verify.

## Acceptance criteria
- prompt outputs match current hardcoded behaviour for all seeded prompt definitions
- CLI-specific behaviour (TASK_COMPLETE stripping) preserved
- toggle ON: prompts served from published definitions
- toggle OFF: prompts served from hardcoded builders
- no agent behaviour regressions

## Validation required
- content parity tests: compare definition-driven vs hardcoded prompt output for each builder (engineering, standard, CLI, project chat, ideas lab)
- toggle ON/OFF branching tests
- CLI-specific behaviour tests
- rollback verification tests (toggle OFF restores exact prior behaviour)
- run `npm test` and report results
