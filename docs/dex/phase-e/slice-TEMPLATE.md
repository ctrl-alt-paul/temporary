# Slice NN — <one-line scope>

**Status:** pending | in progress | shipped (`<commit>`)
**Depends on:** <prior slices / external>
**Estimated size:** small (half day) | medium (1 day) | large (1.5+ days)

## 1. MUST READ FIRST (before any code)

These specs govern the behaviour this slice implements. If your code contradicts the spec and the spec is right, change the code — not the spec. If the spec is wrong, update it in the same PR and flag the change at the top of your commit message.

- `docs/dex/phase-e/<spec>.md` §<section> — <what this covers>
- `docs/dex/<spec>.md` §<section> — <what this covers>
- `docs/agent-references/coding-standards.md` — always
- `docs/agent-references/ps-db-schema.md` — always when touching DB

## 2. Opening prompt (copy into fresh session)

> We're picking up slice <NN> on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-<NN>-<name>.md` in full, then read the spec files
> it lists under "MUST READ FIRST". Confirm branch + service are up. Ask me
> before starting any code not in the acceptance criteria.

## 3. Mistakes we made last time — don't repeat

<Empty for new slices. Fill with real lessons when a drift happens. Don't invent mistakes.>

## 4. What's shipped (context)

<Cross-link to prior commits. Brief — detail lives in commit messages.>

- Commit `<sha>`: <one-line>

## 5. What this slice ships — acceptance criteria

Write as checkboxes. Each checkbox is independently verifiable. Last one is always a CEO sign-off.

- [ ] <observable outcome 1>
- [ ] <observable outcome 2>
- [ ] <tests added and green>
- [ ] Typecheck clean, service boots clean, smoke imports all touched modules pass
- [ ] CEO confirms the behaviour end-to-end

## 6. Files you'll touch

Split by area. Include line numbers where known; **research with `Grep` / `Read` if uncertain — don't guess**.

### Backend
- `server/...js` — <what changes>

### Frontend
- `src/...tsx` — <what changes>

### Migrations
- `server/db/migrations/0NN_<name>.sql` — <columns / seeds>

### Tests
- `tests/<name>.test.ts` — <what it covers>

## 7. Tests to add

- <test file> — <specific cases>
- Test individually (not bulk): `npx vitest run tests/<file>` — the bulk run has a pre-existing parallel-init flake.

## 8. Known gotchas + research-first items

Call out anything you suspect but haven't verified. Use "research first" when the next agent must confirm something before coding.

- **Research first:** <what to confirm + which tool to use>
- <gotcha>
