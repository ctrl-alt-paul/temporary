# Step 11 · Absorb old chat pages — delete ProjectChatPage + IdeasLabPage + Project Review

**Internal tag.** Phase 3 · B5.

**What this file is.** Copy-paste session starter for the deletion slice that collapses the old chat surfaces into Dex HQ scopes. Paste the block below into a new Claude Code session.

**Where this sits.** Fifth step of the UI rebuild. Depends on step 7 (Dex HQ rebuild) because this redirects old routes INTO Dex HQ scopes.

**Ceremony.** Short plan-mode cycle — deletion sweep + route redirects + data migration verification.

**Branch.** `system-audit` (local only).

**Why.** Ideas Lab, Project Chat, and any Project Review page exist as standalone surfaces today. After the Dex HQ rebuild (step 7), those surfaces are redundant — their functionality lives inside scope=idea / scope=project in Dex HQ. This step deletes them. **ChatPage.tsx is NOT touched — it stays as the general-chat surface.**

---

## The prompt — copy-paste below this line

```
Starting step 11 · Absorb old chat pages (Phase 3 · B5). Short plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values.

THE SLICE TO PICK UP:

**Phase 3 · B5 — Absorb old chat pages.** Ships:
- DELETE `src/features/project/ProjectChatPage.tsx` (1128 lines).
- DELETE `src/features/ideas/IdeasLabPage.tsx` (862 lines).
- DELETE any standalone Project Review page component.
- Redirect old routes — `/projects/:id/chat` → `/dex?scope=project&id=:id` · `/ideas` → `/dex?scope=global&filter=ideas` (or similar).
- Data migration verification — `dex_messages` vs `project_chat_messages` tables; any data from old pages must be readable via the new Dex HQ scope queries.
- Grep sweep — `rg 'ProjectChatPage|IdeasLabPage' src/` returns zero matches post-slice.
- ChatPage.tsx stays unchanged — verify via grep that it's NOT modified.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/dex/phase-3-ceo-chief/02-surfaces.md` §"What's gone from today's surface set" table.
2. `docs/dex/phase-3-ceo-chief/07-implementation-phasing.md` · Phase B.

Code to read:
- `src/features/project/ProjectChatPage.tsx` — 1128 lines; identify all queries + mutations + canvas behaviour.
- `src/features/ideas/IdeasLabPage.tsx` — 862 lines; same.
- `src/app/App.tsx` — actual router file (NOT `src/App.tsx`). Route definitions to redirect live here; grep for `/projects/:id/chat` and `/ideas` Route entries.
- `server/services/dex/sessionService.js` — verify scope filtering works for all data.
- `server/repos/` — data-model inventory · does `dex_messages` cover both project-chat + idea-lab content?

Sibling:
- `src/features/chat/ChatPage.tsx` — must NOT be touched. Grep it to understand what it does so you don't accidentally regress the general-chat surface.

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- Step 7 (Dex HQ rebuild) shipped — scope routing must accept the deep-link params.
- Service active.

---

## STEP 3 — INVESTIGATION

Resolve:

1. **Data migration needed?** If `project_chat_messages` is a separate table from `dex_messages`, need a migration to port project-chat history into the scope=project Dex HQ session. Recommend: inspect schemas, decide; if migration needed, make it a pre-commit within this slice.

2. **Route redirect strategy.** Hard redirect (React Router `<Navigate>`) vs soft banner with manual link. Recommend hard redirect + a toast "This surface has moved to Dex HQ" for 2 weeks.

3. **Feature parity check.** What could CEO do on the old pages that isn't yet in Dex HQ scope views? Walk through each feature and confirm it's covered.

4. **Tests referencing the old components.** Grep test files for imports; delete or update.

End-to-end trace:
- CEO navigates to old `/projects/:id/chat` → redirects to `/dex?scope=project&id=:id` → Dex HQ opens with project context.
- CEO navigates to `/ideas` → redirects to global Dex HQ or a filtered ideas view.
- CEO navigates to `/chat` → ChatPage renders unchanged (general chat).

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B5-absorb-old-chat-pages.md`.

Short plan. Emphasise: feature-parity checklist · data-migration sub-commit · grep-sweep acceptance · ChatPage untouched.

---

## STEP 5 — EXECUTE

Commit prefix `refactor(slice-b5):` for deletions; `fix(slice-b5):` if any bug-fix rides along.

Multiple commits:
1. Data migration (if needed).
2. Route redirects in place with old pages still working.
3. Delete old page components.
4. Delete orphaned sub-components + tests.

Critical suites:
- `dex-plan-service` (scope=project context is the new data home)
- `session-service` (existing behaviour preserved)
- `e2e-smoke-service` (project-scoped flows still work)

Manual smoke: every old URL redirects correctly · general-chat ChatPage works · Dex HQ scope=project has equivalent features to the old Project Chat · grep confirms zero remaining imports.

---

## Acceptance criteria

- `rg 'ProjectChatPage' src/` → 0 matches.
- `rg 'IdeasLabPage' src/` → 0 matches.
- `src/features/chat/ChatPage.tsx` unchanged (diff shows zero edits).
- Old URLs redirect to Dex HQ scopes.
- All data previously accessible on old pages accessible via Dex HQ.
- Critical suites green.
- Manual smoke across redirects clean.

---

## Non-negotiable rules

Same as other slices. **ChatPage.tsx is OUT OF SCOPE — do not touch it.**
```

---

_Kickoff created 2026-04-24. Delete after B5 ships._
