# Product — Spec Process

## Step 1: Brief Analysis
- Read `docs/brief.md` thoroughly
- Identify gaps, ambiguities, or contradictions
- Note assumptions that need validation

## Step 2: Requirements Breakdown
- Break each feature into user stories: "As a [user], I want [action], so that [value]"
- Prioritise: Must (MVP) / Should (v1.1) / Could (future)
- Define acceptance criteria for each story — concrete, testable conditions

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

**Design** (`design` department): Visual system, components, wireframes, responsive specs.
Skip ONLY if zero visual/UI elements (e.g. CLI tool, pure API).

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
- Description with acceptance criteria, edge cases, integration points
- `target_services` (optional) — which services this task affects

## Step 7: Write to docs/spec.md
Write the complete spec file containing:
- Part 1: Product requirements (user stories, features, flows, edge cases, technical notes)
- Part 2: Task plan as JSON block wrapped in `<!--TASK_PLAN ... TASK_PLAN-->` markers

### TASK_PLAN Format
```json
<!--TASK_PLAN
{
  "runtime_type": "static|service|node|python|none",
  "test_approach": "Description of how to test this project",
  "services": [
    {
      "name": "api",
      "directory": "backend",
      "startCommand": "npm run dev"
    }
  ],
  "skipped_stages": {
    "design": "reason or null if has tasks",
    "test": null,
    "launch": null
  },
  "tasks": [
    {
      "title": "Clear specific title",
      "type": "scaffolding|feature|integration",
      "department_id": "engineering|design|qa|ops",
      "stage": "design|build|test|launch",
      "priority": "critical|high|medium|low",
      "description": "What to do. Acceptance criteria. Edge cases.",
      "target_services": ["api"]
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
- [ ] Task order respects dependencies
