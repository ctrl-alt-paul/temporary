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

## Documentation
- Update `docs/architecture/CURRENT.md` if you changed structure, patterns, or decisions
- Create or update docs in `docs/` if your work introduces new APIs, services, or significant logic
