# Phase 4 — Management UI

## Objective

Ship the CEO-facing Playbooks + Validation management surface first in a controlled way.

## Scope

### Build
- Playbooks library page
- definition detail view
- binding/usage view
- validation summary view
- attempt/evidence explorer
- diff/version history view
- AI review workflow with model selection

### UI rollout order
1. read-only inspection
2. draft editing
3. diff/review
4. publish controls

Do not expose publish controls before read-only and draft flows are stable.

## Page structure

### PlaybooksLibraryPage (`src/features/playbooks/PlaybooksLibraryPage.tsx`)

Top-level page listing all managed definitions with:
- filterable definition cards (type: playbook|prompt|validation|parser_contract)
- domain filter (engineering, product, design, qa, ops, marketing, ideas, project_chat, discovery, system)
- status filter (draft, published, archived)
- health indicator per definition (based on recent validation results)
- search by title/key

Reference wireframe: `docs/project-studio/playbooks/wireframes/playbooks-library-wireframe.html`

### DefinitionDetailPage (`src/features/playbooks/DefinitionDetailPage.tsx`)

Detail view for a single definition with tabs:

**Overview tab:**
- definition metadata (type, domain, key, status)
- current published version content (rendered markdown or formatted JSON)
- quick stats: total attempts, pass rate, last used, last published

**Bindings tab:**
- list of all bindings (where this definition applies)
- binding dimensions shown: department, stage, task_type, runtime_type, engine
- add/edit/remove bindings (mutating, requires draft flow)

**Evidence tab:**
- recent attempts linked to this definition
- per-attempt: status, engine, model, cost, timestamp
- expandable rows showing artifacts and validation results
- filter by engine, status, date range

**Versions tab:**
- version history with change summaries
- side-by-side diff between any two versions
- published_at timestamps for audit trail

**Validation tab:**
- aggregate validation outcomes (pass/fail/partial rates)
- drift classification breakdown (playbook_gap, validation_gap, prompt_gap, execution_issue, infra_issue)
- recent failures with evidence links

Reference wireframe: `docs/project-studio/playbooks/wireframes/playbook-detail-wireframe.html`

### AI review workflow

Reference wireframe: `docs/project-studio/playbooks/wireframes/playbook-ai-review-wireframe.html`

Flow:
1. CEO triggers "AI Review" from definition detail
2. selects model and review scope (recent evidence, all evidence, specific attempts)
3. backend calls `POST /api/os/definitions/:id/ai-review`
4. returns structured recommendations (not direct mutations)
5. CEO reviews recommendations, approves selected ones
6. approved recommendations create a draft version via `POST /api/os/definitions/:id/ai-draft`
7. CEO reviews diff, then publishes via standard publish flow

### Draft/edit flow

1. CEO clicks "Edit" on a published definition
2. creates a new draft version (copy of current published content)
3. inline editor (markdown for playbooks, structured form for validation/contracts)
4. save draft without publishing
5. preview diff against published version
6. publish requires explicit confirmation

## Required UX outcomes

The page must answer:
- what is this definition for?
- where is it used?
- what evidence shows it is or is not working?
- is drift caused by bad instructions, bad validation, or bad execution?
- what exact change can be made safely?

## Reusable components

- `DefinitionCard` — card with type icon, title, domain badge, health indicator
- `VersionDiffViewer` — side-by-side or unified diff with syntax highlighting
- `AttemptRow` — expandable row for attempt detail with artifacts
- `ValidationSummaryChart` — pass/fail/partial breakdown over time
- `DriftClassificationBadge` — coloured badge for drift type
- `BindingRow` — binding scope display with edit affordance
- `ContentEditor` — markdown editor (playbook/prompt) or structured JSON editor (validation/contract)

## Deliverables

- route/API integration for management surface
- reusable components listed above
- read-only mode first
- draft editing mode second
- publish controls behind explicit review flow

## Acceptance criteria

- a user can inspect a playbook, prompt, validation rule, or parser contract safely
- a user can view evidence and linked validation outcomes from the same surface
- draft edits can be made without affecting runtime
- publish controls require explicit review/apply flow
- AI review returns recommendations, not direct mutations
- bindings are visible and editable per definition

## Validation

Must add/update tests for:
- management APIs
- read-only rendering states
- draft editing states
- diff/review rendering
- publish gating UX
- AI review → draft → publish flow
