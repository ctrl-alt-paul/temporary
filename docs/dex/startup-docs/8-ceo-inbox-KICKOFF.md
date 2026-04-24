# Step 8 · CEO Inbox — unified decision queue

**Internal tag.** Phase 3 · B2.

**What this file is.** Copy-paste session starter for the CEO Inbox surface. Paste the block below into a new Claude Code session.

**Where this sits.** Second step of the UI rebuild. Depends on step 7 (Dex HQ rebuild) because click-through from inbox rows routes to scope-filtered Dex HQ.

**Ceremony.** Full plan-mode cycle — new top-level surface replacing NotificationCenterPage + Proposals page.

**Branch.** `system-audit` (local only).

**Why.** Decisions scattered across multiple pages today. This step consolidates proposals awaiting decision, gates awaiting approval, deliverables pending review, escalations, paused chains, and undo-window items into ONE queue with pills to filter. Becomes the primary CEO mode for decision-making.

---

## The prompt — copy-paste below this line

```
Starting step 8 · CEO Inbox (Phase 3 · B2). Full plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values before every commit.

THE SLICE TO PICK UP:

**Phase 3 · B2 — CEO Inbox.** New `/inbox` route + component. Ships:
- Pills: All / Proposals / Gates / Deliverables / Escalations / Paused / Undo Window.
- List rows with coloured left-border accents per type (cyan proposals · green gates · purple deliverables · red escalations · amber paused · magenta undo).
- Row content: 48px icon slot + title + badge row + meta row + inline action chips (Approve / Reject / Review / Discuss / Undo).
- Escalations pulse with red glow (design-system convention).
- Undo-window rows show countdown (monospace magenta).
- Empty state when clear.
- Click a row → routes to Dex HQ scope=<type>:<id> with that item as context.
- Absorbs functionality from NotificationCenterPage + the old /proposals page.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/dex/phase-3-ceo-chief/02-surfaces.md` §CEO Inbox.
2. `docs/dex/phase-3-ceo-chief/04-tiered-actions.md` — how Tier 3 items + Tier 2 undo rows co-exist in the Inbox.
3. `docs/dex/phase-3-ceo-chief/wireframes/ceo-inbox.html` — visual target.
4. `docs/dex/phase-3-ceo-chief/wireframes/styles.css` — card styles + filter-pill pattern (use real design tokens in production).

Code to read:
- `src/features/notifications/NotificationCenterPage.tsx` — existing page; absorb patterns.
- `src/features/proposals/ProposalsPage.tsx` (if it exists as a separate page).
- `server/services/notificationDispatcher.js` — how notifications get surfaced.
- `server/services/dex/planControlService.js` — gate + proposal data sources.
- `server/repos/auditRepo.js` — audit-log query path.

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- Step 7 (Dex HQ rebuild) has shipped — scope-routing must work for click-through.
- Service active.

---

## STEP 3 — INVESTIGATION

Resolve:

1. **Data aggregation.** Inbox queries 5+ different data sources (proposals · gates · deliverables · escalations · paused_chains · undo_queue). Recommend: new `/api/inbox/list` endpoint that unions these with a type discriminator. Single query from the frontend.

2. **Undo queue implementation.** Does the `undo_queue` table exist yet? It's speced in step 12 (B6 four-tier model). Recommend: create an empty table in THIS slice + gate Tier-2 UI on presence of rows; B6 populates it.

3. **Filter state.** URL-based (`?filter=proposals`) or component state? Recommend: URL-based for shareability + browser back/forward sanity.

4. **Deep-link routing.** Inbox row → Dex HQ scope. Example: proposal row → `/dex?scope=proposal&id=<uuid>`. Confirm step 7's Dex HQ consumes these URL params.

End-to-end trace:
- CEO opens `/inbox` · default "All" view · 4 pending rows + 2 undo-window rows.
- CEO clicks proposal row → `/dex?scope=proposal&id=<uuid>` · Dex HQ scope=proposal opens with context.
- CEO clicks "Approve" chip on gate row → inline approve happens · row disappears from inbox.
- CEO clicks "Undo" chip on undo-window row → reverts · row disappears.
- Filter pills narrow the list.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B2-ceo-inbox.md`.

Standard sections. Emphasise: aggregation endpoint · filter state · click-through routing · Tier-2 undo surfacing.

Call `ExitPlanMode`.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-b2):`.

Critical suites:
- NEW `inbox-list-endpoint.test.ts`
- NEW `inbox-filter.test.tsx`
- `notification-phase-e` (ensure NotificationCenterPage absorption doesn't regress events)
- `dex-plan-control` (gate + proposal read path)

Manual smoke: boot dev server · seed some pending proposals + gates + deliverables · open `/inbox` · verify pills filter correctly · click rows · verify routing.

---

## Acceptance criteria

- `/inbox` renders all 7 pill types correctly.
- Filtering via URL param works + browser back/forward sane.
- Empty-state copy appears when nothing pending.
- Click-through to Dex HQ scope works for each row type.
- Undo-queue table exists (empty; populated in B6).
- Coloured left-borders + pulse animation match design system.
- NotificationCenterPage deprecated (`/notifications` redirects to `/inbox`).
- Standalone `/proposals` page deprecated (redirects to `/inbox?filter=proposals`).
- Critical suites green.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-24. Delete after B2 ships._
