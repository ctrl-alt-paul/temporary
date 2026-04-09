# Cutover Ordering

Do not cut everything over at once. This doc defines the subsystem-by-subsystem migration order, rationale, and rollback strategy.

## Principles

- migrate read-only inventory first (zero runtime risk)
- migrate definitions next (draft/published model means no runtime impact until publish)
- migrate evidence layer per-engine (isolate blast radius)
- migrate validation per-subsystem (one check at a time, not all at once)
- each subsystem cutover must have a feature toggle and rollback path

## Ordering

### Slice 1 — Inventory (read-only)
**What:** seed all definitions, bindings, contracts into inventory tables from current files/code
**Runtime change:** none
**Risk:** zero — purely additive
**Rollback:** drop inventory tables
**Depends on:** Phase 1 complete

### Slice 2 — Playbook definitions (draft mode)
**What:** current playbook markdown modules become versioned definitions; `assemblePlaybook()` reads published definitions instead of filesystem
**Runtime change:** assembly source changes from fs to DB (published version = current file content)
**Risk:** low — initial publish seeds from current files, so content identical
**Rollback:** toggle `assemblePlaybook()` back to filesystem read
**Depends on:** Phase 2 definition layer

### Slice 3 — Parser contract definitions
**What:** marker formats, regexes, expected schemas registered as first-class definitions
**Runtime change:** parsers read contract metadata from definitions (format, schema); actual parsing logic stays in existing services initially
**Risk:** low — metadata is descriptive, not yet driving runtime
**Rollback:** parsers fall back to hardcoded constants
**Depends on:** Phase 2 definition layer

### Slice 4 — Evidence normalisation (CLI engine)
**What:** CLI task attempts and project chat sessions produce canonical evidence artifacts
**Runtime change:** evidence persistence adds normalised artifact records alongside existing storage
**Risk:** medium — new write path, but existing storage unaffected
**Rollback:** stop writing artifact records; existing evidence untouched
**Depends on:** Phase 3 evidence layer

### Slice 5 — Evidence normalisation (OpenClaw engine)
**What:** OpenClaw task attempts produce canonical evidence artifacts
**Runtime change:** same as Slice 4 but for gateway sessions
**Risk:** medium
**Rollback:** same as Slice 4
**Depends on:** Phase 3 evidence layer

### Slice 6 — Evidence normalisation (discovery/scan)
**What:** scan runs, proposals, validation reports produce canonical evidence artifacts
**Runtime change:** evidence persistence adds artifact records alongside existing storage
**Risk:** low-medium — discovery is less latency-sensitive
**Rollback:** stop writing artifact records
**Depends on:** Phase 3 evidence layer

### Slice 7 — Task completion validation cutover
**What:** `validationService.validateTaskCompletion()` consumes validation definitions instead of hardcoded check list
**Runtime change:** check list comes from published definition; checks themselves are same logic
**Risk:** medium — wrong definition could skip checks or add unwanted ones
**Rollback:** toggle back to hardcoded check list
**Depends on:** Slice 2 (definitions) + Slice 4/5 (evidence)

### Slice 8 — Gate validation cutover
**What:** `gateService.validateAdvancement()` consumes definitions
**Runtime change:** gate requirements from definition instead of hardcoded per-stage rules
**Risk:** medium — gate is a critical path
**Rollback:** toggle back to hardcoded gate rules
**Depends on:** Slice 7

### Slice 9 — QA bug routing cutover
**What:** `qaBugRoutingService` consumes parser contract definitions for BUG_FIXES
**Runtime change:** marker format and routing logic driven by definition
**Risk:** low — QA is a well-isolated subsystem
**Rollback:** toggle back to hardcoded BUG_FIXES parsing
**Depends on:** Slice 3 (contracts)

### Slice 10 — Management UI ship
**What:** Playbooks page with inspection, editing, evidence, drift views
**Runtime change:** CEO can edit definitions (draft → review → publish)
**Risk:** low — changes gated behind publish workflow
**Rollback:** disable Playbooks page feature flag
**Depends on:** Slices 2-9

### Slice 11 — Prompt definition cutover
**What:** prompt builders consume template definitions instead of hardcoded assembly
**Runtime change:** prompt content from published definitions
**Risk:** high — prompts drive all agent behaviour
**Rollback:** toggle back to hardcoded prompt builders
**Depends on:** Slice 10 (management UI for inspection/editing)

### Slice 12 — Evidence normalisation (work queue / scheduled jobs)
**What:** scheduled job runs produce canonical evidence artifacts
**Runtime change:** `jobRunLogService` writes `os_artifacts` alongside existing `job_run_log` rows
**Risk:** low — scheduled jobs are background; no user-facing latency impact
**Rollback:** stop writing artifact records for scheduled jobs
**Depends on:** Phase 3 evidence layer

### Slice 13 — Cursor evidence normalisation
**What:** Cursor engine evidence mapped to canonical model (with documented gaps)
**Runtime change:** best-effort evidence capture for Cursor
**Risk:** low — Cursor already has weaker evidence; this improves it
**Rollback:** stop writing artifact records for Cursor
**Depends on:** Phase 3 evidence layer

## Feature toggle strategy

Each slice should be gated by a config flag:
```
os_inventory_enabled: true/false
os_playbook_definitions: true/false
os_contract_definitions: true/false
os_evidence_cli: true/false
os_evidence_openclaw: true/false
os_evidence_discovery: true/false
os_validation_definitions: true/false
os_gate_definitions: true/false
os_qa_definitions: true/false
os_prompt_definitions: true/false
os_management_ui: true/false
os_evidence_scheduler: true/false
os_evidence_cursor: true/false
```

On rollback, set the flag to false. Existing data in new tables is preserved for debugging but not consumed by runtime.
