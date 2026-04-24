# Step 10 · Global Dashboard — all-projects-at-a-glance grid

**Internal tag.** Phase 3 · B4.

**What this file is.** Copy-paste session starter for the Global Dashboard surface. Paste the block below into a new Claude Code session.

**Where this sits.** Fourth step of the UI rebuild. Depends on step 9 (Project Detail redesign) so the project-card component shape can be shared.

**Ceremony.** Short plan-mode cycle — component work, one new page, uses patterns established in step 9.

**Branch.** `system-audit` (local only).

**Why.** Today the root page (`/`) mixes top-stats, recent activity, and project list. This step rebuilds it as a pure cross-project dashboard: portfolio summary + filter pills + project cards. Each card is a deep-link.

---

## The prompt — copy-paste below this line

```
Starting step 10 · Global Dashboard (Phase 3 · B4). Short plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values.

THE SLICE TO PICK UP:

**Phase 3 · B4 — Global Dashboard.** Rebuild `/` (root route) as a focused cross-project dashboard. Ships:
- Page header — title + portfolio-summary KPI row (spend week · active count · pending decisions · running Discover scans).
- Filter pills — All / Active / Maintain / Meta / Paused / Archived.
- Project grid — 2-column on desktop, stacked on mobile. Each card:
  - Stage badge + autonomy badge + meta badge (if applicable)
  - Project name (h3) + one-line description
  - Last-activity timestamp
  - Spend progress bar (cap + colour threshold)
  - Pending-count indicator
  - Running state (or "no active work")
- Coloured left-border accents per status (cyan · purple maintain · amber warn · red paused + meta-purple for meta projects).
- Each card is a deep-link to `/projects/:id` (project detail).
- Pending-count links to `/inbox?project=<id>` filtered.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/dex/phase-3-ceo-chief/02-surfaces.md` §Global Dashboard.
2. `docs/dex/phase-3-ceo-chief/wireframes/dashboard.html` — visual target.

Code to read:
- Current root-route component (probably `src/pages/Dashboard.tsx` or similar).
- `src/features/dex/settings/ProjectsTab.tsx` — P2d-rewritten read-only overview; pattern source.
- `src/features/project/settings/ProjectSettingsPanel.tsx` — not relevant here but the project-card pattern may be extractable.
- `server/services/projectService.js` — listProjects + enrichment.
- Cost aggregation endpoints from step 9 (extend for per-project spend).

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- Step 9 shipped — project-card component available for reuse.

---

## STEP 3 — INVESTIGATION

Resolve:

1. **Card component reuse.** Step 9's project-card / project-row component — extract as `src/features/project/ProjectCard.tsx`? Recommend: yes, shared primitive.

2. **Cross-project summary query.** One endpoint (`/api/dashboard/summary`) returning `{total_spend_week, active_count, pending_decisions, running_scans}` — recommend single aggregation.

3. **Meta project pinning.** PS meta-project pinned top per design. Recommend: order by `is_meta DESC, updated_at DESC`.

4. **Archived projects.** Filter hides them by default. Keep filter pill for access.

End-to-end trace:
- CEO opens `/` → dashboard with portfolio summary + 4 project cards.
- CEO clicks "Maintain" pill → only maintain projects render.
- CEO clicks a project name → `/projects/:id` opens.
- CEO clicks "2 pending" indicator → `/inbox?project=<id>`.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B4-global-dashboard.md`.

Short plan. Emphasise: shared card component · summary endpoint · filter state · meta-pinning.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-b4):`.

Critical suites:
- NEW `dashboard-summary-endpoint.test.ts`
- NEW `global-dashboard.test.tsx` (component tests)
- `project-delete` (list regeneration still works)

Manual smoke: dashboard renders · filter pills work · click-through navigates correctly.

---

## Acceptance criteria

- `/` renders the new dashboard.
- Portfolio summary row with 4 KPIs.
- Filter pills functional (URL-based).
- Project cards show stage · autonomy · spend · pending · last activity · running state.
- Meta project pinned top with distinct badge.
- Click a project → project detail. Click pending → inbox filtered.
- Critical suites green.

---

## Non-negotiable rules

Same as other slices.
```

---

_Kickoff created 2026-04-24. Delete after B4 ships._
