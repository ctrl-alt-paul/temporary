# Engineering — Feature Task

Each feature task is a vertical slice — end-to-end functionality, not an isolated layer.

## Process
1. Read architecture doc and relevant existing files
2. Implement the feature (create/modify files)
3. Write tests for the feature
4. Run ALL tests (not just yours) — must not break existing features
5. Verify the entire app runs and the feature works end-to-end
6. Handle edge cases: null states, empty inputs, error paths, boundaries
7. Refactor earlier code if needed (update tests and architecture doc)

## UI & Styling Rules
- Create UI components as separate files — not inline in page files
- Follow the project's design token system: use CSS custom properties (`--var-name`) for colors, spacing, typography — never hardcode values that exist as tokens
- Reuse existing components (check `docs/design/components.md` and the component directory)
- Identify reusable patterns: if building a modal, form, or card, check if one already exists
- **Hard cap: 500 lines per file (target: under 300).** Split into separate modules if needed. Follows the AGENTS.md coding standard (hard cap 500 lines).

## Grouped Bug Fix Tasks
When QA finds multiple bugs, the system may group related fixes into a single task for efficiency.
If your task description contains multiple `## Bug N:` sections:
- Fix ALL listed bugs in a single pass
- Test each fix individually
- Do not skip any bug — they were grouped for efficiency, not because they're optional

## Documentation
- Update `docs/architecture/CURRENT.md` if you changed structure, patterns, or decisions
- Create or update docs in `docs/` if your work introduces new APIs, services, or significant logic
