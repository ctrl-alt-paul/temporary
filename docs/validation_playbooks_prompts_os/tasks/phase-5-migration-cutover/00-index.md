# Phase 5 Tasks — Migration and Cutover

## Prerequisites
- Phase 1-3 complete (schema, services, evidence layer)
- Phase 4 complete before Task 11 (prompt cutover requires management UI for inspection)

## Task order
1. [01-build-seed-and-backfill-tooling.md](./01-build-seed-and-backfill-tooling.md) — seed inventory + backfill evidence
2. [02-build-toggle-infrastructure.md](./02-build-toggle-infrastructure.md) — feature toggle storage + service
3. [03-cutover-playbook-definition-runtime.md](./03-cutover-playbook-definition-runtime.md) — Slice 2: `os_playbook_definitions`
4. [04-cutover-parser-contract-runtime.md](./04-cutover-parser-contract-runtime.md) — Slice 3: `os_contract_definitions`
5. [05-cutover-cli-evidence-runtime.md](./05-cutover-cli-evidence-runtime.md) — Slice 4: `os_evidence_cli`
6. [06-cutover-openclaw-evidence-runtime.md](./06-cutover-openclaw-evidence-runtime.md) — Slice 5: `os_evidence_openclaw`
7. [07-cutover-discovery-evidence-runtime.md](./07-cutover-discovery-evidence-runtime.md) — Slice 6: `os_evidence_discovery`
8. [08-cutover-task-validation-runtime.md](./08-cutover-task-validation-runtime.md) — Slice 7: `os_validation_definitions` (depends on 03, 05, 06)
9. [09-cutover-gate-validation-runtime.md](./09-cutover-gate-validation-runtime.md) — Slice 8: `os_gate_definitions` (depends on 08)
10. [10-cutover-qa-contract-runtime.md](./10-cutover-qa-contract-runtime.md) — Slice 9: `os_qa_definitions` (depends on 04)
11. [11-cutover-prompt-definition-runtime.md](./11-cutover-prompt-definition-runtime.md) — Slice 11: `os_prompt_definitions` (depends on Phase 4)
12. [12-cutover-scheduler-evidence-runtime.md](./12-cutover-scheduler-evidence-runtime.md) — Slice 12: `os_evidence_scheduler`
13. [13-cutover-cursor-evidence-runtime.md](./13-cutover-cursor-evidence-runtime.md) — Slice 13: `os_evidence_cursor`

## Rules
- One cutover slice at a time. No bundled risky slices.
- Each cutover task references its slice from `../../08-cutover-ordering.md`.
- Tasks 01-02 are infrastructure; tasks 03-13 are runtime cutovers.
- Evidence cutovers (05-07, 12-13) can proceed in any order relative to each other.
- Validation cutovers (08-09) must follow definition cutovers (03) and evidence cutovers (05-06).
- Prompt cutover (11) is last because it is highest risk and requires management UI for rollback.
