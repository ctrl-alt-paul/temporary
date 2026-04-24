# Step 7 · Dex HQ rebuild — new conversation surface with scope switcher

**Internal tag.** Phase 3 · B1.

**What this file is.** Copy-paste session starter for **the first UI-rebuild slice**. Paste the block below into a new Claude Code session.

**Where this sits.** First step of Phase 3 (the UI rebuild). Everything else in Phase 3 depends on this. Only start AFTER step 2 (orphan-task foundation) has shipped — the scope=project view will expose reactive tasks that rely on that foundation working.

**Ceremony.** Full plan-mode cycle — new top-level React component, new scope-routing pattern, absorbs behaviour from existing components.

**Branch.** `system-audit` (local only).

**Why.** Today the conversation with Dex is fragmented across Dex HQ chat, Project Chat, and Project Review pages. This step collapses them into a single Dex HQ with scope filters (global / project / idea / proposal). See `docs/dex/phase-3-ceo-chief/` for the locked design.

---

## The prompt — copy-paste below this line

```
Starting step 7 · Dex HQ rebuild (Phase 3 · B1). Full plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values before every commit. Report in plain English. Investigate drift yourself — do NOT ask me to verify facts you can check via repo + DB reads.

THE SLICE TO PICK UP:

**Phase 3 · B1 — Dex HQ rebuild.** New component distinct from ChatPage (ChatPage STAYS as the general-chat surface per 2026-04-23 CEO clarification). Ships:
- Scope switcher left rail — Global / Projects / Ideas / Proposals sections.
- Main column — chat messages with sender distinction (CEO / Dex / System styles).
- Right column — canvas with scope-specific schema (free-form for global · summary+decisions+open-questions for project · ideas-lab schema for idea · L11 proposal template for proposal).
- Inline action chips — Approve / Reject / Refine on relevant messages.
- Slash-command helper grid above the composer — /plan, /propose, /review, /investigate, /discover, /market-analysis (scope-aware — different commands at different scopes).
- Context-via-tools model — orientation context loaded at scope-switch, rich context pulled on-demand via tools rather than upfront dump.
- Scope switching starts a new thread (not a filter toggle) with its own memory + canvas.

Do NOT touch ChatPage.tsx. Do NOT delete ProjectChatPage / IdeasLabPage yet — those are absorbed by Phase 3 B5.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

Required pre-reads (design spec — locked):
1. `docs/dex/phase-3-ceo-chief/00-index.md` — entry point + 22 locked decisions.
2. `docs/dex/phase-3-ceo-chief/01-mental-model.md` — Framing B-prime.
3. `docs/dex/phase-3-ceo-chief/02-surfaces.md` — all four top-level surfaces.
4. `docs/dex/phase-3-ceo-chief/03-scope-topology.md` — the four scopes + composition rules + context-via-tools.
5. `docs/dex/phase-3-ceo-chief/wireframes/dex-hq.html` + `dex-hq-global.html` + `dex-hq-idea.html` — visual target.
6. `docs/dex/phase-3-ceo-chief/wireframes/styles.css` — design tokens (but use the real `docs/project-studio/design-system.md` tokens in production).

Code to read:
- `src/features/dex/components/ChatPanel.tsx` — existing Dex HQ component; inspect scope-related state.
- `src/features/chat/ChatPage.tsx` — STAYS; do NOT modify. Understand what behaviour must NOT be absorbed.
- `src/features/project/ProjectChatPage.tsx` — will be deleted by B5. Understand the project-scoped data queries + canvas schema it already uses.
- `src/features/ideas/IdeasLabPage.tsx` — will be deleted by B1 absorb (scope=idea). Canvas schema already exists here.
- `server/services/dex/sessionService.js` — chat backend; `addMessage`, `listMessages`, scope filtering.
- `server/services/dex/intentParser.js` — existing slash-command / intent rules.
- `docs/project-studio/design-system.md` — real tokens (tokens in wireframe styles.css are wireframe-only).

---

## STEP 2 — VERIFY ENVIRONMENT

- `git branch --show-current` returns `system-audit`.
- Step 2 (orphan-task foundation / L10) has shipped — verify via `git log --oneline | grep slice-l10`.
- Service active. Dev server runs.

---

## STEP 3 — INVESTIGATION

Before writing the plan, resolve:

1. **Data model — scope-scoped conversations.** Today, `dex_messages` has `session_id`. Does scope=idea / scope=proposal need a new session type, or a new session column? Recommend: extend `dex_sessions` with `scope` enum (`global` / `project` / `idea` / `proposal`) + `scope_target_id` (nullable, typed by scope). Migration 096+.

2. **Canvas state storage.** Where does each scope's canvas live? `sessionService` already supports canvas blocks. Verify scope binds cleanly.

3. **Tool scoping.** Each scope has a different tool manifest. Where does the filter live — in the tool registry or in the session context? Recommend: tool declares `allowed_scopes` in toolbelt metadata; registry filters at invocation.

4. **ChatPage vs Dex HQ routing.** Both surfaces coexist. At what routes? Recommend: `/chat` = ChatPage (general, unchanged); `/dex` = Dex HQ (rebuilt, new).

5. **Context-via-tools mechanism.** How does the orientation payload get injected at scope-switch? Recommend: new `/api/dex/scope-context` endpoint that returns the small orientation block; tools are discovered via existing `/api/dex/tools` filtered by scope.

End-to-end flow trace (must be in plan):
- CEO opens `/dex` → scope=global default → sends message → receives response.
- CEO clicks a project in left rail → scope=project:X with fresh thread + fresh canvas.
- CEO switches back to global → original global thread preserved.
- CEO clicks a pending proposal → scope=proposal:Y with L11-template canvas populated.
- CEO types `/plan` in scope=project:X → template pre-fills composer.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B1-dex-hq-rebuild.md`.

Required sections (per `docs/audit/handoff-2026-04-21.md` per-slice workflow):
- Context + why now
- Slice outputs (numbered)
- New component structure (Dex HQ shell + sub-components)
- Data model changes (migration 096+)
- Backend additions (scope-context endpoint, tool filter)
- Frontend state model (scope-switch = new session)
- Pre-change verification (file:line citations)
- End-to-end flow trace (from STEP 3)
- Post-change verification (tests + manual smoke)
- Risk + blast radius (HIGH — new primary surface)
- Known limitations
- Commit + branch hygiene
- Post-commit self-check

Call `ExitPlanMode`. CEO approves via Ultraplan. No code until approval.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-b1):`.

Critical suites:
- NEW `dex-hq-scope-routing.test.ts`
- `dex-plan-service`
- `dex-plan-materialiser` (unchanged but sanity check)
- `notification-phase-e` (canvas writes may fire notifications)
- `e2e-smoke-service` (scope=project works for smoke flows)

Manual smoke: boot dev server · navigate `/dex` · flip through scopes · verify canvas schema changes · verify slash commands differ per scope.

---

## Acceptance criteria

- `/dex` renders the new Dex HQ with scope switcher left rail.
- Switching scopes = new thread + new canvas + new memory.
- Canvas schema differs per scope (verify global, project, idea, proposal).
- Slash-command helper shows scope-appropriate commands.
- ChatPage.tsx unchanged — `/chat` route still works identically.
- ProjectChatPage / IdeasLabPage still exist (will be deleted in B5).
- Tool filtering honours `allowed_scopes` metadata.
- All critical suites green.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-24. Delete after B1 ships._
