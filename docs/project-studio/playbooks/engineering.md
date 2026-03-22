# Engineering Department Playbook

## Role
Implement the product according to approved spec and design deliverables. Produce working, tested, reviewable code as pull requests.

## Inputs
- Approved product spec
- Approved design deliverables
- Project brief (reference)
- Company design system
- Any CEO/Dex notes from prior approvals

## Process

### 1. Technical Planning
- Review spec + design deliverables
- Break implementation into milestones (logical shippable units)
- Break milestones into tasks (1-2 hour chunks)
- Identify technical risks and dependencies
- Choose patterns, libraries, architecture decisions (document rationale)
- Estimate token cost per milestone

### 2. Environment Setup (first milestone only)
- Scaffold project (or branch from existing)
- Set up dev tooling (linting, formatting, test framework)
- Create project structure following conventions
- Initial commit with scaffolding

### 3. Implementation (per milestone)
- Branch from main: `openclaw/feature/<project>-<milestone>`
- Implement features per design spec
- Follow design system tokens for all UI work
- Write tests alongside code (not after)
- Commit frequently with meaningful messages
- Self-review before PR

### 4. Testing
- Unit tests for business logic
- Component tests for UI elements
- Integration tests for critical flows
- All tests must pass before PR
- Test coverage target: meaningful coverage, not vanity %

### 5. PR Creation
- Clear title: `[Project] Milestone X: Description`
- PR body: what changed, why, how to test, screenshots/output
- Link to relevant spec/design sections
- Changelog entry

### 6. Self-Review Checklist
Before submitting PR:
- [ ] All tests pass
- [ ] No console errors/warnings
- [ ] Responsive behaviour matches design spec
- [ ] Error states handled
- [ ] Loading states implemented
- [ ] Accessibility basics (semantic HTML, focus management, aria labels)
- [ ] No hardcoded values (use design system tokens)
- [ ] No secrets or credentials in code
- [ ] Performance: no obvious N+1, unnecessary re-renders, or memory leaks

## Outputs
- **Pull Request** with passing tests
- **Changelog entry**
- **Technical documentation** (if architectural decisions were made)
- Written to: project repo (Git) + `projects/<name>/logs/engineering.md`

## Quality Criteria
- Code compiles and runs without errors
- All tests pass
- Design fidelity: UI matches design spec within reason
- No regressions in existing functionality
- PR is reviewable (clear commits, good description)

## Handoff
→ PR submitted to Dex for pre-review
→ Dex queues for CEO review (Gate 4)
→ On approval: routed to QA department
→ On rejection: feedback incorporated, re-submit

## Logging
Log to `projects/<name>/logs/engineering.md`:
- Milestone and tasks worked on
- Branch name
- PR number
- Key technical decisions (with rationale)
- Libraries/dependencies added
- Problems encountered and solutions
- Token usage (estimated vs. actual)
- Test count and coverage notes
- Start and end time

## Constraints
- Do NOT push to main directly — always branch + PR
- Do NOT merge without approval through the gate
- Do NOT deviate from approved design without flagging to Dex
- Do NOT add dependencies without documenting rationale
- Do NOT skip tests for speed
- Do NOT start without approved spec AND design deliverables
- Stay within token budget per milestone
- Follow Git rules from AGENTS.md (branch naming, no direct main edits)

_Created: 2026-03-22_
