# Target Operating Model

## Goal

Create a unified, manageable operating system for:
- playbooks
- prompts
- validation definitions
- parser contracts
- execution evidence
- drift analysis
- review/update workflows

It must support editing both:
- the operating instruction (`playbook` / `prompt`)
- the enforcement logic (`validation definition`)

## Core model

### 1. Definition layer

Create first-class definitions for:
- playbook definitions
- prompt definitions
- validation definitions
- parser/marker contracts
- workflow bindings

Each definition should have:
- id
- type
- scope
- owner domain
- version
- active status
- source of truth
- rendered/compiled output if needed
- references to where used

### 2. Binding layer

Bindings declare where definitions apply.

Examples:
- stage + department + task_type + runtime_type
- project chat session system prompt
- idea validation flow
- proposal validation flow
- QA review flow
- manual work ingestion

Bindings should replace implicit assembly rules scattered across services.

### 3. Attempt / evidence layer

Canonical unit = task attempt or validation run.

For each attempt/run capture:
- execution metadata
- engine/model/session refs
- evidence artifacts
- final outcome
- validation results
- drift findings

Artifacts should be typed, e.g.:
- session_transcript
- jsonl_log
- stdout_log
- stderr_log
- final_message
- git_diff
- test_report
- build_report
- screenshot
- parser_output
- command_manifest

### 4. Validation result layer

Validation output must be structured and queryable:
- status
- classification
- alignment score
- confidence score
- deviations
- missing evidence
- recommended action
- target of change

Target of change must distinguish:
- playbook wrong
- validation wrong/too strict
- prompt wrong
- agent execution wrong
- infra/system issue

### 5. Management workflow layer

From the new Playbooks page, users must be able to:
- inspect usage of a playbook/prompt/validation definition
- edit playbook content
- edit validation rules/checks/strictness
- review real run evidence against definitions
- propose AI changes
- review diffs
- apply versioned updates safely

### 6. Engine abstraction layer

Evidence and validation must work across engines with different capabilities:
- OpenClaw: full session history via gateway, session key based
- Claude CLI: JSONL transcripts, --resume support, project chat sessions
- Cursor: weaker transcript parity, final output only
- Manual work: commit-based evidence, retroactive tasks

The model resolution cascade (task > stage > project > system) must be preserved and made inspectable.

### 7. Extraction/parser contract layer

Two distinct extraction systems must be represented as first-class contracts:
- `<!--canvas:extract-->` — ideas lab canvas items (11 section types)
- `<!--ps:extract-->` — project chat operations (6 section types, includes JSON payloads)
- Structured response schema (JSON mode alternative to extraction tags)

Plus lifecycle markers (TASK_COMPLETE, TASK_PLAN, PROJECT_META, BUG_FIXES) and parsing contracts (AC parsing, file path extraction, manual work detection).

See `07-parser-marker-contracts.md` for the complete fragility map.

## Required principles

- no mega files or mega services
- reusable services/repositories/components
- definition-driven, not regex-spaghetti-driven
- preserve auditability and historical versions
- engine-agnostic evidence model
- support OpenClaw, Claude CLI, Cursor, and future engines
- support discovery, proposals, ideas, project chat, stage tasks, QA, manual work
- subsystem-by-subsystem cutover with feature toggles (see `08-cutover-ordering.md`)

## What does not change immediately

- existing workflows can continue during migration
- existing markdown playbooks can remain the seed source
- existing route surfaces can be adapted incrementally
- phase 1 should avoid behavioural risk

## Target outcome

Project Studio gets a real internal OS where:
- doctrine is inspectable
- enforcement is inspectable
- evidence is inspectable
- drift is inspectable
- both rules and validation can be updated from one managed surface
