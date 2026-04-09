# Phase 2 — Definition Layer

## Objective

Create editable, versioned definitions for playbooks, prompts, validation rules, and parser contracts.

## Scope

### Build
- definition model for:
  - playbook module (content, department, task_type scope)
  - prompt template/system prompt (content, parameters, assembly rules)
  - validation definition (checks, severity, required/advisory, thresholds)
  - parser contract (marker format, regex, expected schema, failure protocol)
- versioning and draft/published states
- binding model for where each definition applies
- compatibility adapters so existing runtime can consume published definitions

### Important
This phase must support editing both:
- the instruction side (playbook content, prompt template)
- the enforcement side (validation definition, parser contract)

### Validation definitions must include
- checks (list of named checks with pass/fail logic)
- severity (error / warning / info)
- required vs advisory
- thresholds/strictness
- evidence requirements
- drift classification rules (playbook wrong / validation wrong / prompt wrong / agent wrong / infra issue)

### Parser contract definitions must include
- marker/delimiter format (regex pattern)
- expected payload schema (JSON shape or text rules)
- which service parses it
- failure protocol (nudge, retry, error, skip)
- side effects on successful parse (list of downstream actions)

## Concrete definition mappings

### Playbook definitions (from Phase 1 inventory)
Each playbook module becomes a versioned definition:
- `engineering/common` → definition with scope: department=engineering, always_included=true
- `engineering/feature` → definition with scope: department=engineering, task_type=feature
- `engineering/testing-static` → definition with scope: runtime_type=static
- ... (all 20 modules from Phase 1 table)

### Prompt definitions
Each prompt builder function becomes a template definition:
- Engineering task prompt template (parameters: project context, playbook, index, prior summaries, testing instructions, task details)
- Standard task prompt template (parameters: department, playbook, project context, task details)
- Project chat system prompt template (parameters: project, brief, tasks, canvas, validation)
- Ideas lab system prompt template (parameters: canvas state, idea name)
- Market validation prompt template (parameters: entry type, context, search results)

### Validation definitions
Each validation subsystem becomes a definition:
- Task completion validation (checks: files_changed, tests_written, tests_pass, app_runs, architecture_doc, test_count_stable, acceptance_criteria)
- Gate advancement validation (checks: per-stage task completion requirements)
- Market validation (sections: competitors_demand, users_monetisation, gtm_effort, risks_recommendation)

### Parser contract definitions
Each marker from `07-parser-marker-contracts.md` becomes a contract definition:
- TASK_COMPLETE (marker, detection logic, nudge protocol)
- TASK_PLAN (marker, JSON schema, side effects: task creation + service config)
- PROJECT_META (marker, JSON schema, side effects: project update)
- BUG_FIXES (marker, JSON schema, side effects: bug task creation)
- canvas:extract (tag format, field schema, side effects: canvas items)
- ps:extract (tag format, field schema, side effects: canvas items → task CRUD)
- Structured response schema (JSON schema, side effects: operations dispatch)

## Deliverables

- versioned definition storage (tables + repos)
- binding resolver (replaces implicit assembly rules)
- compile/render service where needed (assemble playbook from definitions)
- admin APIs for CRUD + preview + diff
- diff/version comparison support

## Acceptance criteria

- an engineering task playbook can be represented as versioned definitions
- a validation definition can be represented and versioned
- parser contracts like TASK_COMPLETE / PROJECT_META / BUG_FIXES are first-class definitions
- changes can be drafted without affecting runtime until published
- existing `assemblePlaybook()` can be adapted to consume published definitions
- existing `parseTaskPlan()` etc. can be adapted to read contract definitions

## Risks to watch

- over-centralising too fast — keep definitions close to current structure
- breaking implicit assembly assumptions in `orchestratorService.js`
- mixing UI content editing with runtime compilation logic
- version proliferation — need cleanup/archival strategy

## Validation

Must add/update tests for:
- version lifecycle (draft → published → archived)
- publish/draft behaviour
- binding resolution precedence (task > stage > department > global)
- validation definition parsing/serialization
- parser contract matching
- backwards compatibility with current assembly logic
