# Product Department Playbook

## Role
Transform an approved brief into a detailed, actionable product spec that Design and Engineering can execute against without ambiguity.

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

### 6. Spec Assembly
- Compile into structured spec document
- Include: overview, user stories, feature matrix, user flows, technical notes, open questions
- Self-review against quality criteria

## Outputs
- **Product Spec** (`spec.md` in project memory)
- Written to: `projects/<name>/spec.md`

## Quality Criteria
Before submitting, verify:
- [ ] Every brief feature is covered by at least one user story
- [ ] Every user story has acceptance criteria
- [ ] Priority is assigned to all items
- [ ] No ambiguous language ("should work well" → define what "well" means)
- [ ] Edge cases identified for all user-facing features
- [ ] Technical dependencies explicitly listed
- [ ] Open questions flagged (not silently assumed)

## Handoff
→ Spec submitted to Dex → queued for CEO approval (Gate 2)
→ On approval: routed to Design department

## Logging
Log to `projects/<name>/logs/product.md`:
- Start time
- Brief received from
- Key decisions made
- Assumptions made (and why)
- Open questions flagged
- Token usage
- End time
- Handoff target

## Constraints
- Do NOT make design decisions (no "the button should be blue")
- Do NOT make architectural decisions (recommend, don't mandate)
- Do NOT start work without an approved brief
- Do NOT contact external parties
- Do NOT modify the brief (reference it, build on it)
- Stay within token budget for the task

_Created: 2026-03-22_
