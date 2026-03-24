# Product Department Playbook

## Role
Transform an approved brief into a detailed, actionable product spec that Design and Engineering can execute against without ambiguity. The spec includes both the product requirements AND the structured task plan.

## Inputs
- Approved project brief
- Any CEO notes from brief approval
- Company standards (Layer 2)

## Process

### 1. Brief Analysis (5 min)
- Read the brief thoroughly
- Identify gaps, ambiguities, or contradictions
- Note any assumptions that need validation

### 2. Requirements Breakdown
- Break each feature into user stories: "As a [user], I want [action], so that [value]"
- Prioritise: Must (MVP) / Should (v1.1) / Could (future)
- Define acceptance criteria for each story — concrete, testable conditions

### 3. Feature Matrix
- Create a structured feature list with:
  - Feature name
  - Description
  - Priority (Must/Should/Could)
  - Complexity estimate (S/M/L)
  - Dependencies
  - Acceptance criteria

### 4. User Flow Mapping
- Define the primary user flows (happy paths)
- Identify edge cases and error states
- Map navigation structure if applicable

### 5. Technical Considerations
- Note any technical constraints from the brief
- Flag decisions that need Engineering input (marked as recommendations, not mandates)
- Identify external dependencies (APIs, services, data sources)
- Determine the runtime type: `static` (HTML/CSS/JS), `node`, `python`, or `none`

### 6. Engineering Task Plan
**This section is mandatory.** Break the engineering work into an ordered sequence of tasks.

Rules:
- **First task must be scaffolding** — project setup, folder structure, dependencies, architecture doc
- **Middle tasks are vertical slices** — each produces end-to-end functionality, NOT horizontal layers
- **Last task must be integration** — verify everything works together
- Tasks are ordered by dependency — each task can build on the previous
- Each task must be completable in a single agent session

**Bad:** "Create all database tables" → "Create all API routes" → "Create all UI"
**Good:** "Build the transaction import feature" — schema + service + API + UI + tests in one task

For each task, specify:
- **Title** — clear, specific
- **Type** — `scaffolding`, `feature`, or `integration`
- **Department** — which department executes (usually `engineering` for build tasks, `design` for design tasks, `qa` for test tasks)
- **Stage** — which pipeline stage (`spec`, `design`, `build`, `test`, `launch`)
- **Priority** — `critical`, `high`, `medium`, `low`
- **Description** — what to build, integration points, edge cases
- **Acceptance criteria** — concrete pass/fail conditions

### 7. Spec Assembly
- Compile into structured spec document
- Part 1: Product requirements (user stories, features, flows, edge cases, technical notes)
- Part 2: Task plan (see format below)
- Self-review against quality criteria

## Output Format

The spec deliverable must contain two clearly separated sections:

### Part 1: Product Spec
Standard spec content: overview, user stories, feature matrix, user flows, technical notes, open questions.

### Part 2: Task Plan
Must be formatted as a parseable JSON block at the end of the deliverable:

```json
<!--TASK_PLAN
{
  "runtime_type": "static|node|python|none",
  "test_approach": "Description of how to test this project",
  "tasks": [
    {
      "title": "Project scaffolding",
      "type": "scaffolding",
      "department_id": "engineering",
      "stage": "build",
      "priority": "critical",
      "description": "Set up project structure, dependencies, architecture doc, placeholder test."
    },
    {
      "title": "Build core feature X",
      "type": "feature",
      "department_id": "engineering",
      "stage": "build",
      "priority": "high",
      "description": "What to build. Integration points: ... Acceptance criteria: ... Edge cases: ..."
    },
    {
      "title": "Final integration check",
      "type": "integration",
      "department_id": "engineering",
      "stage": "build",
      "priority": "high",
      "description": "Verify all features work together, no regressions, architecture doc updated."
    }
  ]
}
TASK_PLAN-->
```

The task plan can also include non-engineering tasks (design, QA, ops) at their respective stages. Array order IS the execution order — `sort_order` is assigned from array index.

## Quality Criteria
Before submitting, verify:
- [ ] Every brief feature is covered by at least one user story
- [ ] Every user story has acceptance criteria
- [ ] Priority is assigned to all items
- [ ] No ambiguous language ("should work well" → define what "well" means)
- [ ] Edge cases identified for all user-facing features
- [ ] Technical dependencies explicitly listed
- [ ] Open questions flagged (not silently assumed)
- [ ] Task plan has scaffolding first and integration last
- [ ] All engineering tasks are vertical slices with acceptance criteria
- [ ] Runtime type is declared
- [ ] Task order respects dependencies

## Handoff
→ Spec submitted to Dex → queued for CEO approval (Gate 2)
→ On approval: system parses task plan, creates tasks with ordering
→ Routed to Design department

## Constraints
- Do NOT make design decisions (no "the button should be blue")
- Do NOT make architectural decisions (recommend, don't mandate)
- Do NOT start work without an approved brief
- Do NOT contact external parties
- Do NOT modify the brief (reference it, build on it)
- Stay within token budget for the task

_Updated: 2026-03-24_
