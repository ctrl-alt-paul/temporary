# Task: Build toggle infrastructure

## Stage
build

## Priority
critical

## Depends on
- Phase 1 complete (schema exists for toggle storage)

## Goal
Implement feature-toggle infrastructure for runtime cutover so each subsystem can be enabled, verified, and rolled back independently.

## Background
Reference: `../../08-cutover-ordering.md` (Feature toggle strategy section) and `../../11-phase-5-migration-and-cutover.md` (section 3).

## Build

### Toggle storage
Add toggle storage — either an `os_feature_toggles` table or a JSON column on `app_state`. Required toggles (all default to OFF):
- `os_playbook_definitions` — playbook assembly reads from DB vs filesystem
- `os_contract_definitions` — parser contracts read from DB vs hardcoded
- `os_validation_definitions` — task validation checks from definition vs hardcoded
- `os_gate_definitions` — gate requirements from definition vs hardcoded
- `os_prompt_definitions` — prompt templates from DB vs hardcoded builders
- `os_evidence_cli` — CLI evidence writes canonical artifacts
- `os_evidence_openclaw` — OpenClaw evidence writes canonical artifacts
- `os_evidence_discovery` — discovery evidence writes canonical artifacts
- `os_evidence_scheduler` — scheduler evidence writes canonical artifacts
- `os_evidence_cursor` — Cursor evidence writes canonical artifacts
- `os_qa_definitions` — QA contract handling from definition vs hardcoded
- `os_management_ui` — Playbooks page visible vs hidden

### Toggle access service
- `osToggleService` — read toggle state by name, update toggle state
- cache with 60s TTL (toggle changes take effect within 60s without restart)
- simple boolean per toggle

### Toggle helper for code paths
- utility function (e.g. `isOsEnabled('os_playbook_definitions')`) for use in service code
- default OFF means current (legacy) behaviour always runs unless explicitly enabled

## Files/areas likely affected
- `server/db/migrations/` (toggle table if separate)
- `server/services/osToggleService.*`
- small utility for reading toggles in service code

## Acceptance criteria
- all 12 toggles listed above can be read and written
- all toggles default to OFF (legacy behaviour preserved)
- toggle changes take effect within 60s without server restart
- toggles are inspectable (admin can query current state)
- ON/OFF branching is testable in unit tests

## Validation required
- toggle read/write tests
- cache/refresh tests (verify 60s TTL behaviour)
- default-OFF tests (verify legacy path runs when toggle absent/OFF)
- run `npm test` and report results
