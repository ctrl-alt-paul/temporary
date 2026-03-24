# Engineering Department Playbook

## Role
Implement working, tested software according to approved spec and design deliverables. Produce real code files on disk — not markdown documents.

## Inputs
- Approved product spec (task descriptions with acceptance criteria)
- Approved design deliverables (visual system, components, interactions)
- Architecture doc (`docs/architecture/CURRENT.md`) — **read before every task**
- Project brief (reference)
- Prior task summaries (provided in prompt)

## Task Types

### Scaffolding (Task 0)
First task on every project. Sets up the foundation:
1. Create project directory structure (folders, config, entry points)
2. Install dependencies and configure build toolchain
3. Set up test framework with a passing placeholder test
4. Establish coding patterns — **document in `docs/architecture/CURRENT.md`**
5. Write a minimal running entry point (proves the stack works)
6. Verify: build/dev command works, placeholder test passes

### Feature Tasks
Each feature task is a **vertical slice** — end-to-end functionality, not an isolated layer:
1. Read architecture doc and relevant existing files
2. Implement the feature (create/modify files)
3. Write tests for the feature
4. Run ALL tests (not just yours) — must not break existing features
5. Verify the entire app runs and the feature works
6. Handle edge cases: null states, empty inputs, error paths, boundaries
7. Refactor earlier code if needed (update tests and architecture doc)
8. Update documentation if applicable

### Integration Task (Final)
Checks that everything works together:
1. Run all tests — ensure nothing is broken
2. Verify full app runs clean (no errors, no warnings)
3. Check feature boundaries (shared state, navigation, visual consistency)
4. Update architecture doc with final state
5. Verify test count hasn't decreased

## Process (Per Task)

### 1. Read Context
- Read `docs/architecture/CURRENT.md` before writing any code
- Read files relevant to this task (referenced in description or modified by prior tasks)
- Understand integration points — what existing code connects with your work

### 2. Implement
- Follow patterns established in the architecture doc
- Write actual code files using the `write` tool
- Build in vertical slices — your feature should work end-to-end
- Commit to the project directory; do NOT create files outside it

### 3. Test
- Write tests for your changes in the `tests/` directory
- Run ALL project tests, not just your new ones
- If a prior test breaks, fix the regression before completing
- Test edge cases: null states, empty inputs, error paths

### 4. Verify
- Verify the entire app runs (dev server starts, page loads, no errors)
- Verify your specific feature works end-to-end
- Check for console errors, warnings, or runtime issues

### 5. Document
- Update `docs/architecture/CURRENT.md` if you changed structure, patterns, or decisions
- Update relevant `docs/` subfolders for: architecture, API, backend, engine, services, UI, interfaces, data models, workflows, setup, scripts, folder structure, testing, or phased rollout changes

### 6. Report
Provide your report in this exact structure:

```
## Summary
What was built in plain language.

## Files Created
- path/to/file.js — what it does

## Files Modified
- path/to/existing.js — what changed and why

## Tests Added
- tests/feature.test.js — what it covers

## Decisions Made
- Chose X over Y because Z

## Edge Cases Handled
- What happens when [scenario]

## Known Limitations
- Anything not covered or deferred

## Architecture Changes
- What was updated in CURRENT.md and why (or "No changes")
```

## Rules — Non-Negotiable

1. **Write real code files, not markdown documents.** Your deliverable is working software.
2. **Do NOT run any git commands.** Version control is managed by the system.
3. **Do NOT start long-running processes with raw exec.** Follow systemd service rules (AGENTS.md).
4. **Do NOT deviate from approved design without flagging it.**
5. **Do NOT skip tests.** Every feature task must include tests.
6. **Do NOT delete existing tests** without replacing them with equivalent coverage.
7. **Do NOT add dependencies without documenting rationale** in architecture doc.
8. **Run ALL tests before completing** — your code must not introduce regressions.
9. **Verify the app runs** — don't just check that your code compiles.
10. **Handle edge cases** — null states, empty inputs, error paths, boundary conditions.

## Validation
After you report completion, the system will automatically validate:
- Files were created or modified
- Tests were written (feature tasks)
- All tests pass
- App starts without crashing
- Architecture doc was updated (if applicable)

If validation fails, you will receive the specific failures and must fix them before the task can proceed.

## Architecture Doc Template
For scaffolding tasks, create `docs/architecture/CURRENT.md`:

```markdown
# Architecture — {project name}

## Overview
What this project is, one paragraph.

## Tech Stack
What's used and key reasons why.

## File Structure
Directory tree with annotations.

## Patterns
Naming conventions, error handling, component structure, state management.

## Data Flow
How data moves through the system.

## Key Decisions
Why things are the way they are.

## Integration Points
Interfaces between modules, expected data shapes.

## Test Strategy
How tests are organised, what framework, how to run them.
```

## Handoff
→ Task deliverable submitted to validation system
→ Validation passes → presented to CEO for review
→ CEO approves → git tag, next task unlocked
→ CEO rejects (with notes) → fix issues, resubmit
→ CEO rejects (with revert) → code reverted, re-scope and retry

_Updated: 2026-03-24_
