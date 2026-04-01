# Product — Spec Process

## Step 1: Brief Analysis
- Read `docs/brief.md` thoroughly
- Identify gaps or contradictions
- Note assumptions needing validation

## Step 2: Requirements Breakdown
- Break each feature into user stories: "As a [user], I want [action], so that [value]"
- Prioritise: Must (MVP) / Should (v1.1) / Could (future)
- Define acceptance criteria — concrete, testable conditions

## Step 3: Feature Matrix
For each feature: name, description, priority (Must/Should/Could), complexity (S/M/L), dependencies, acceptance criteria.

## Step 4: User Flow Mapping
- Define primary user flows (happy paths)
- Identify edge cases and error states
- Map navigation structure if applicable

## Step 5: Technical Considerations
- Note technical constraints from the brief
- Flag decisions needing Engineering input (as recommendations, not mandates)
- Identify external dependencies (APIs, services, data sources)
- Determine runtime type: `static` (HTML/CSS/JS), `service` (Node/Python), or `none`

## Step 6: Task Plan — ALL Stages Required

Plan tasks across ALL relevant pipeline stages.

### Stage coverage (include tasks or explicitly skip with reason):

**Design** (`design` department): Visual system, components, layouts, responsive specs.
Skip ONLY if zero visual/UI elements (e.g. CLI tool, pure API).
- Task 1: Visual system (always included when design stage has tasks) — type: `"feature"`
- Task 2: Interactive wireframe (include for UI-heavy projects: apps, dashboards, pages) — type: `"wireframe"`
  - Skip for non-visual projects (CLI tools, APIs, pure backend services)
  - The wireframe task depends on the visual system task (reads its output)

**Build** (`engineering` department): Scaffolding first, vertical slice features, integration last.
Tasks ordered by dependency. Each task is a complete vertical slice, NOT a horizontal layer.

**Test** (`qa` department): Functional testing, edge cases, cross-device if applicable.

**Launch** (`ops` or `engineering` department): Deployment/publishing task.

### For multi-service projects (e.g. backend API + frontend UI):
- Scaffolding covers ALL services in one task
- Feature tasks should be vertical slices crossing both services where possible
- If a feature is purely backend or purely frontend, note which service it affects
- Task descriptions must specify which service/directory the work targets

### Task descriptions must include:
- Title, type (`scaffolding` | `feature` | `integration`), department_id, stage, priority
- `target_services` (optional) — which services this task affects
- Description using the **mandatory 5-section format**: `**What to build:**` / `**Acceptance criteria:**` (bullet, testable) / `**Primary files:**` (starting point) / `**Out of scope:**` (features not behaviours) / `**Dependencies:**`. No prose. Self-contained.

## Step 7: Write to docs/spec.md

⚠️ **CRITICAL — Read carefully before writing anything:**

**Your chat response is a SHORT SUMMARY only** (under 500 words). It tells the CEO what you did.
**The full spec and TASK_PLAN go in the file `docs/spec.md` — NOT in your response.**

The system validates `docs/spec.md` on disk. If the TASK_PLAN block is missing from the file, validation fails and you will be asked to retry. Do not put the TASK_PLAN in your response — put it in the file.

Write the complete spec file containing:
- Part 1: Product requirements (user stories, features, flows, edge cases, technical notes)
- Part 2: Task plan as a JSON block wrapped in `<!--TASK_PLAN ... TASK_PLAN-->` markers

### TASK_PLAN Format

The TASK_PLAN block goes inside `docs/spec.md`. Use exactly these markers:

```
<!--TASK_PLAN
{ ... json ... }
TASK_PLAN-->
```

Field reference:
- `runtime_type`: `"static"` | `"service"` | `"node"` | `"python"` | `"none"`
- `recommended_engine`: `"openclaw"` (simple static) | `"claude-code"` (multi-file/service) | `"cursor"` (if requested)
- `test_approach`: string describing how the project should be tested
- `services`: array of service definitions (optional — omit for static/simple projects)
- `skipped_stages`: object with a key for every stage — value is reason string if skipped, `null` if has tasks
- `tasks`: array of task objects (see below)

### Task object fields (Non-Negotiable)

Every task in the `tasks` array MUST include ALL of:
- `"title"`: short descriptive title
- `"type"`: `"scaffolding"` | `"feature"` | `"integration"` | `"wireframe"` (required for engineering; use `"feature"` for others, `"wireframe"` for interactive wireframe tasks)
- `"department_id"`: `"engineering"` | `"design"` | `"qa"` | `"ops"` | `"marketing"` | `"product"`
- `"stage"`: `"design"` | `"build"` | `"test"` | `"launch"`
- `"priority"`: `"critical"` | `"high"` | `"medium"` | `"low"`
- `"description"`: what to do, acceptance criteria, edge cases

⚠️ The field is `"department_id"` — NOT `"department"`. Using `"department"` will fail validation.

### Full TASK_PLAN example

```
<!--TASK_PLAN
{
  "runtime_type": "static",
  "recommended_engine": "openclaw",
  "test_approach": "Manual QA of all features in browser. Automated tests in tests/ directory.",
  "services": [],
  "skipped_stages": {
    "design": null,
    "test": null,
    "launch": null
  },
  "tasks": [
    {
      "title": "Visual system and layout",
      "type": "feature",
      "department_id": "design",
      "stage": "design",
      "priority": "critical",
      "description": "Define colour palette, typography, component styles."
    },
    {
      "title": "Project scaffolding",
      "type": "scaffolding",
      "department_id": "engineering",
      "stage": "build",
      "priority": "critical",
      "description": "Create file structure, stubs, architecture doc."
    },
    {
      "title": "Core feature implementation",
      "type": "feature",
      "department_id": "engineering",
      "stage": "build",
      "priority": "critical",
      "description": "**What to build:**\nImplement main feature.\n\n**Acceptance criteria:**\n- Criterion X\n- Criterion Y\n\n**Primary files:**\n- `src/feature.js`\n\n**Out of scope:**\n- No secondary features\n\n**Dependencies:**\n- Requires: Scaffolding complete"
    },
    {
      "title": "Full QA pass",
      "type": "feature",
      "department_id": "qa",
      "stage": "test",
      "priority": "high",
      "description": "Test all acceptance criteria."
    },
    {
      "title": "Publish to here.now",
      "type": "feature",
      "department_id": "ops",
      "stage": "launch",
      "priority": "high",
      "description": "Deploy and write deployment report."
    }
  ]
}
TASK_PLAN-->
```

- `services` is optional — omit for static or simple single-service projects
- `target_services` per task is optional — if omitted, all services apply
- Array order IS execution order within each stage
- `skipped_stages`: include an entry for every stage — reason string if skipped, `null` if has tasks

## Quality Checklist
Before submitting, verify:
- [ ] Every brief feature covered by at least one user story
- [ ] Every user story has acceptance criteria
- [ ] Priority assigned to all items
- [ ] No ambiguous language ("should work well" → define what "well" means)
- [ ] Edge cases identified for all user-facing features
- [ ] Build tasks: scaffolding first, integration last
- [ ] All engineering tasks are vertical slices with acceptance criteria
- [ ] Runtime type declared
- [ ] Recommended engine declared
- [ ] Task order respects dependencies
- [ ] TASK_PLAN is written to `docs/spec.md` — NOT in your response
- [ ] Every task has `department_id` (not `department`)
