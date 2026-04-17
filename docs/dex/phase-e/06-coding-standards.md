# Phase E §06 — Coding Standards Enforcement

**Status:** Draft (2026-04-17)
**Scope:** Fix the Gloworm 2.0 finding that global coding standards (700-line cap, no-any, path aliases, services layer, design tokens, etc.) never reached the OC gateway agent that built the project. Two-pronged approach: (1) compact "Engineering Constraints" bound OS definition injected into every engineering task prompt, (2) post-run validators that fail deliverables objectively on measurable rule breaches.

---

## 1. Problem

- Build tasks on Gloworm 2.0 were dispatched to the OC gateway with a prompt assembled from the project's playbook + phase summaries + prior tasks — but **no coding-standards**. The deliverable was approved with *"single HTML file, design tokens applied, correct module sections"* because the reviewer was validating against the brief's "single HTML file" constraint, not coding-standards.
- Paul asked: *"injecting the entire coding-standards into OC gateway idea — is this wise? it could effect the context and max prompt size."*
- Answer: don't inject the whole 1000-line `coding-standards.md`. Inject a **compact constraints block (~60 lines)** of non-negotiables. Complement with post-run validators that catch objective breaches without needing the agent to self-police.

## 2. Compact "Engineering Constraints" block

### 2.1 Shape

A single markdown block, ≤ 60 lines, hard rules only. Goes into every engineering task prompt. Stored as an OS definition — editable without code change.

Content (draft; revised during implementation):

```markdown
# Engineering Constraints (non-negotiable)

## File structure
- **700-line hard cap per file.** Target under 400. If you touch a file over the cap, split it.
- **Single responsibility per file.** Do one thing.
- **Services layer.** All external API calls go through a typed service module; components never call APIs directly.
- **No monolithic bundles.** Even for small apps: separate HTML, CSS, JS minimum; use modules when total JS > ~500 lines.

## TypeScript / JavaScript
- TS strict mode: **no `any`**, no untyped props, no implicit returns.
- Path aliases: `@/components`, `@/services`, `@/types`, `@/hooks`. No `../../..` relative imports.
- Error handling: **every async op has an error branch.** No silent failures.

## UI / Design
- **No hardcoded design values.** All colours / spacing / radii / shadows use design tokens.
- Components are dumb: no business logic, no API calls, no raw fetch.

## Comments
- Default to no comments. Only add when the WHY is non-obvious (hidden constraint, subtle invariant, workaround for a specific bug).
- Don't describe what well-named code already says.

## Cleanliness
- Leave every file cleaner than found.
- Boy-scout small refactors while you're in there.
```

Live version stored in `os_definitions` (see §4) and editable from a settings page.

### 2.2 Where it gets injected

`server/prompts/taskPromptBuilder.js` — both `buildEngineeringPrompt` and `buildStandardPrompt`. New section, high in the prompt (before playbook, after project context) so the agent sees it early.

### 2.3 Prompt size impact

Current prompt for a typical Gloworm build task (§Phase-E doc §§06): ~6–10K tokens (project index + phase summary + playbook + prior tasks + testing instructions).

Adding the ~60-line block: ~400 tokens. Negligible (~4–6% of prompt). Well within context budget; cache-friendly if prompt caching is added later.

## 3. Post-run validators

Checks that run automatically after a build task completes, before deliverable is approved. If they fail, deliverable gets status `validator_failed` and is sent back to the agent with the failure list.

### 3.1 Validators included in Phase E

| Validator | Rule | Hard / soft |
|---|---|---|
| **file_size** | No source file exceeds 700 lines | Hard (fail deliverable) |
| **monolith_check** | For projects with `runtime_type='static'` and total JS > 500 lines: at least 2 JS files in the project, or module imports in `index.html` | Hard |
| **no_any** | TS files contain no `: any` or `as any` (with narrow escape hatches documented in the constraints block) | Hard |
| **no_relative_deep_imports** | No `import` with `../../../` or deeper | Hard |
| **no_hardcoded_colors** | Source files contain no hex colours `#[0-9a-fA-F]{3,6}` outside `theme/` or `tokens/` | Soft (flag, don't fail) |
| **no_silent_catch** | No `catch (e) {}` or `catch { }` with empty body in async functions | Hard |
| **boy_scout** | Diff size vs. lines-changed ratio; excessive unrelated churn flagged | Soft |

### 3.2 Implementation

`server/services/validators/` — new directory; one file per validator.

```
validators/
  fileSize.js
  monolith.js
  noAny.js
  noRelativeDeepImports.js
  noHardcodedColors.js
  noSilentCatch.js
  boyScout.js
  index.js         // exports runAll(projectPath, changedFiles) -> {passes, failures}
```

Orchestration hook: `orchestratorService.createDeliverable(params)` at `server/services/orchestratorService.js:351` — after deliverable row is inserted and before the `shouldAutoApprove` check (around line 402), call `validators.runAll(project.path, params.files)`. If any hard failure, set deliverable status `validator_failed` instead of `pending_review` and skip auto-approval.

### 3.3 Agent feedback loop

When deliverable is `validator_failed`, the agent gets re-dispatched with the same task but with a follow-up prompt block:

```
## Previous attempt failed validators
The following constraints were breached:
- file_size: src/app.js has 847 lines (cap 700). Split into multiple modules.
- no_any: src/state.ts:42 uses `any` — replace with proper type.

Fix these before producing a new deliverable.
```

Max retry count: 3 (configurable `dex_settings.validator_max_retries=3`). After that, escalate to CEO.

### 3.4 Existing columns — relation

Two existing columns are near-neighbours but distinct:

- `validation_reports` (table) — used by `marketValidationService` for proposal market-validation. **Not the same thing.** Do not reuse.
- `task_deliverables.validation_json` (existing column) — already populated by `updateDeliverableValidation()` at `orchestratorService.js:596` with file lists + existing runtime-test validation info.

Phase E adds a separate column to keep concerns distinct (existing runtime tests vs. new coding-standards validators):

```sql
ALTER TABLE task_deliverables ADD COLUMN validator_results_json TEXT;
-- JSON: {passes: string[], failures: [{validator, file, line?, message}]}
```

Alternative considered and rejected: merging into `validation_json`. Rejected because the existing column carries file lists + test results; mixing coding-standards results into the same blob complicates readers. Two columns, two purposes.

## 4. OS definition storage

Per Paul's rule: "every playbook, prompt, validation rule must be a managed OS definition in the PS database."

### 4.1 Storage

`os_definitions` table already has 71 rows seeded (mostly `definition_type='playbook'` for engineering/product playbooks, from Phase B). The schema uses `definition_type`, `key`, `title`, `owner_domain`, `status`, `current_version_id` — versioning via linked `os_definition_versions` table. Body markdown lives on the version row, not the definition row.

Seed in migration 077 (two-step: definition + version):

```sql
INSERT INTO os_definitions (id, definition_type, key, title, owner_domain, status, current_version_id, created_at, updated_at)
VALUES (
  'os-def-engineering-constraints-v1',
  'engineering_constraints',
  'global',
  'Engineering Constraints (Phase E)',
  'engineering',
  'published',
  'os-ver-engineering-constraints-v1',
  datetime('now'), datetime('now')
);

INSERT INTO os_definition_versions (id, definition_id, version_number, body_md, created_at)
VALUES ('os-ver-engineering-constraints-v1', 'os-def-engineering-constraints-v1', 1, '<constraints block markdown>', datetime('now'));
```

### 4.2 Binding

`os_bindings` row binds the definition to `department=engineering` (all task types). Prompt builder reads the bound definition's current version at runtime; if absent, falls back to a hardcoded safe default (so a missing seed doesn't crash engineering runs).

### 4.3 Editing

New settings page `/settings/os-definitions` (or link from Dex settings) exposes active definitions for editing. Each save creates a new `os_definition_versions` row and flips `os_definitions.current_version_id` to it. Existing rows are preserved — full history retained.

### 4.4 Dex audit

Dex can read the constraints block itself when CEO asks: *"What coding standards are the agents given?"* — answers from the OS definition's current version body. Keeps Dex honest about what it's enforcing.

## 5. Project-specific overrides

Not every project should run with full standards. A personal quick-prototype project may opt out of some hard rules. New column on `projects`:

```sql
ALTER TABLE projects ADD COLUMN coding_standards_mode TEXT DEFAULT 'strict';
-- 'strict' (default), 'relaxed' (soft-only), 'off' (no injection, no validators)
```

Defaults to `strict` to match the rest of PS. Brief signals `prototype` / `poc` can auto-recommend `relaxed` during project creation; CEO confirms.

## 6. Spec playbook fix

(Cross-reference: root of the Gloworm issue.) The spec playbook currently allows the brief's "single HTML file" to flow through as a tech mandate. Today's `docs/project-studio/playbooks/product/spec.md` documents `recommended_engine` in the TASK_PLAN block (around line 82) but makes **no mention** of complexity buckets or task-level duration estimates. Fix all three gaps in one coordinated playbook edit:

**(a) Brief tech constraints → hints**

Edit spec.md to explicitly label brief tech constraints as *hints for engineering to consider*, not mandates. Spec output's Technical Considerations section must categorise each brief tech reference as:
- `hint_strong` — CEO likely cares (domain, security, data privacy)
- `hint_weak` — narrative framing, not a constraint (e.g., "single HTML" for a game brief is preference, not a law)

**(b) `recommended_engine` → `recommended_tier`**

TASK_PLAN JSON gains `recommended_tier: 1|2|3` (optional; maps to ladder). The legacy `recommended_engine` field is deprecated but kept readable by `planService.parseTaskPlan` for backcompat; when present, mapped to tier via the agent_config ladder. Migration: `planService.js:245-249` updated to write `recommended_tier` onto `project_stage_settings[build].min_tier_override` (a non-binding ceiling) instead of `projects.build_engine`. Dex orchestration preserves full override authority.

**(c) Per-task `complexity_bucket` + `estimated_duration_min`**

TASK_PLAN's `tasks` array gains two per-task fields:
- `complexity_bucket`: `"S" | "M" | "L"` — feeds §03 tier resolver (L bumps +1 tier)
- `estimated_duration_min`: integer minutes — feeds §09 calendar slot math

Parser change: `planService.createTasksFromPlan` (called from `planService.parseTaskPlan`) persists these to `tasks.complexity_bucket` and `tasks.estimated_duration_min` (both added in migration 074).

Fallback when spec omits: heuristic from §09 §2.2 (task_type × complexity_bucket table). Spec agent is encouraged to emit, not required — keeps old specs parseable.

**(d) Brief keyword pipeline**

Brief keywords still scan during project creation (`projectService.createProjectFromBrief`) to set `projects.brief_signals_json` (migration 076). Signals flagged to CEO but NOT auto-written to tech_stack mandates.

All four changes ship together; the playbook is re-seeded into `os_definitions` if that's where it lives (confirmed: playbook rows exist in `os_definitions` with `definition_type='playbook'`). If still on-disk + in-DB dual-sourced, both are updated in the same commit.

## 7. What this does NOT do

- Does not replace human code review. The validators are objective; judgment tasks still need a reviewer (Phase F: reviewer sub-agent).
- Does not enforce every rule in `coding-standards.md`. Covers the measurable ones. Subjective rules ("prefer composition over inheritance") remain in the full doc for reference but aren't gated.
- Does not cover non-code tasks (research, proposal content). Only engineering build/integration tasks.

## 8. Acceptance checks

Phase E §06 is done when:

1. `os_definitions` row for `engineering_constraints:v1` present; prompt builder injects it into every engineering prompt.
2. A build task producing a 1000-line file is marked `validator_failed` by the `file_size` validator; agent retries.
3. A build task producing a monolithic `app.js` in a `runtime_type=static` project fails `monolith_check`.
4. `no_any` catches TS files using `any`; `noRelativeDeepImports` catches `../../..`.
5. CEO can edit the constraints block from a settings UI; change reflected in subsequent task prompts.
6. `coding_standards_mode='relaxed'` projects skip soft validators but still run hard ones.
7. Spec playbook updated; `recommended_engine` no longer auto-writes to `projects.build_engine`.

## 9. Resolved decisions

- **Compact block + post-run validators**, not full doc injection. Saves context; catches real breaches.
- **OS-definition-backed**, editable without redeploy.
- **Project-level opt-out** (`coding_standards_mode`) — strict default, explicit relaxation.
- **Spec playbook edited as part of this work** — tech hints, not mandates.
- **Hard vs soft validators** — hard fails deliverable; soft flags for CEO visibility.

_Last updated: 2026-04-17_
