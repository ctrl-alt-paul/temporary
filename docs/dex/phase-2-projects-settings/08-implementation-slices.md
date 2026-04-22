# Implementation slices — P2a through P2e

Each slice gets its own plan-mode cycle. The list below is the sequencing spec + dependencies + acceptance criteria.

## P2a — Panel shell + migration + field wiring

**Ceremony:** Full plan-mode cycle (CEO-approved 2026-04-22).
**Depends on:** nothing — all design decisions locked.

**Ships:**

- New file `src/features/project/settings/ProjectSettingsPanel.tsx`.
- New section files under `src/features/project/settings/sections/`:
  - `GeneralSection.tsx` (full)
  - `EnginePinsSection.tsx` (full — ports StageSettingsDialog Engine + Approvals + per-stage wireframe logic)
  - `QaSection.tsx` (full — qa_bug_routing writes to `project_stage_settings`, qa_block_mode writes to new column, auto_run_qa_fixes writes to authority_rules)
  - `NotificationsSection.tsx` (full if A2; full-with-Phase-3-pending-label if A1/A3)
  - `ReportsSection.tsx` (full-with-Phase-3-pending-label)
  - `IntegrationsSection.tsx` (full — lifts GitHubDocsTab)
  - `DangerZoneSection.tsx` (full — lifts ToolPermissionsSection)
- DB migration: 2 new nullable columns (A2) or 3 (A1/A3) — see `06-backend-contract.md`.
- `PATCH /api/pipeline/projects/:id` allowlist extended to accept the new mode columns.
- Mount at `ProjectDetailPage.tsx:568-570` replaces StageSettingsDialog site #1.
- State variable rename `showStageSettings → showProjectSettings`.
- Footer "Open legacy dialog" escape hatch retained.

**Acceptance:**

- Panel renders in modal from project detail page.
- Each pill loads, saves, and surfaces its own loading / error state.
- No regression in `resolveExecutionContext` test suite.
- `rg 'showStageSettings' src/` returns zero matches.
- Critical suites pass one-at-a-time: `notification-phase-e`, `scheduler-plan-gate`, `project-delete`, `heartbeat-service`.

**Explicit non-ship (deferred to later P2x):**

- No preset bar (P2b).
- No gear icon in ChatPanel (P2c).
- Dex HQ Projects tab unchanged (P2d).
- `StageSettingsDialog.tsx` still on disk (P2e).

## P2b — Preset bar + apply-preset endpoint

**Ceremony:** Short plan-mode cycle (CEO-approved 2026-04-22) — new endpoint + orchestrator + rollback semantics merits a review pass.
**Depends on:** P2a shipped.

**Ships:**

- New endpoint `POST /api/pipeline/projects/:id/apply-preset`.
- Server-side orchestrator: 7 × stage-settings upserts + 1 × projects PATCH + 1 × authority upsert (+ notification_preferences rows if A2).
- Audit events `PRESET_APPLIED` / `PRESET_PARTIAL`.
- New frontend components:
  - `src/features/project/settings/presets/PresetBar.tsx`
  - `src/features/project/settings/presets/PresetDiffModal.tsx`
- Preset bar sticky at top of panel.
- CEO-approved bundle values for Production / Smoke / Background / Off-hours (locked via design-doc review).

**Acceptance:**

- Each of 4 presets applies cleanly on happy path.
- Partial failure produces `PRESET_PARTIAL` audit row with accurate diff.
- Re-applying same preset is idempotent.
- `Engine pins unchanged by this preset` callout visible in diff preview.

## P2c — Gear icon in Dex HQ chat header

**Ceremony:** Skip plan-mode, execute directly from this design doc (CEO-approved 2026-04-22). 30-line ChatPanel edit with a `session.type === 'project'` guard; the design already specifies everything.
**Depends on:** P2a shipped.

**Ships:**

- Edit `src/features/dex/components/ChatPanel.tsx` header (line 177-202).
- Append `<Button icon={Settings} title="Project settings" />` after the model selector.
- Guard: `session.type === 'project' && session.project_id`.
- Click mounts `<Modal className="max-w-4xl h-[85dvh] flex flex-col">` wrapping `<ProjectSettingsPanel projectId={session.project_id} />` (same geometry as the project detail page mount — `max-w-4xl` + fixed `h-[85dvh]` to prevent shrinkage on short tabs per 2026-04-22 CEO feedback).
- Desktop + mobile responsive (matches existing header breakpoints).

**Acceptance:**

- Gear icon appears only for project-scoped sessions.
- Opening the panel while chat is streaming does not disrupt the stream.
- Closing the panel unmounts it cleanly (React Query cache retained for next open).

## P2d — Soft-deprecate Dex HQ > Projects tab + remove site #2

**Ceremony:** Short plan-mode cycle (CEO-approved 2026-04-22) — ProjectsTab rewrite + removal of StageSettingsDialog mount site #2 + URL-param escape hatch are enough moving parts to warrant a plan.
**Depends on:** P2a shipped. Should follow P2b + P2c so the new panel has full functionality before the old surface loses its editing path.

**Ships:**

- Rewrite `src/features/dex/settings/ProjectsTab.tsx` as a read-only "Projects overview":
  - Name + autonomy badge + last-activity timestamp
  - Deep-link into `ProjectSettingsPanel` via `<Link to="/projects/:id?settings=open">` (or similar URL param mechanism)
- Remove the `StageSettingsDialog` mount at `ProjectCard.tsx:116-122` (site #2). The "Stage Settings" button becomes the same deep-link.
- Keep the full `ProjectCard` reachable at `?legacy=1` as insurance.
- Delete orphaned sub-components that were only used by the old card (`AuthoritySection`, `SchedulingSection`, etc. — depends on whether they were lifted or not in P2a).

**Acceptance:**

- Dex HQ > Projects tab shows read-only overview.
- Clicking any per-project link opens the new panel with the correct project.
- `?legacy=1` still reachable in case of regression.
- `rg 'StageSettingsDialog' src/features/dex/` returns zero matches (site #2 gone).

## P2e — Hard-remove StageSettingsDialog

**Ceremony:** Skip plan-mode, execute directly (CEO-approved 2026-04-22). Deletion sweep; `rg 'StageSettingsDialog' src/` returning zero is the acceptance check.
**Depends on:** P2a + P2b + P2c + P2d all shipped and in CEO-verified production use for ≥ 2 weeks.

**Ships:**

- Delete `src/features/project/StageSettingsDialog.tsx`.
- Delete `?legacy=1` escape hatch.
- Delete "Open legacy dialog" footer link in ProjectSettingsPanel.
- Audit sweep for any remaining importers of `StageSettingsDialog` → zero matches required.
- Remove any orphaned sub-components.

**Acceptance:**

- `rg 'StageSettingsDialog' src/` returns zero matches.
- Panel is the only surface for per-project settings.
- Critical suites + full smoke pass.

## Dependency graph

```
                ┌──── P2b (presets)
                │
P2a (shell)  ───┼──── P2c (gear icon)
                │
                └──── P2d (soft-deprecate) ──── P2e (hard-remove)
```

P2b / P2c can ship in either order after P2a. P2d should land after both so the old surface isn't the only functional edit path while users are still learning the new panel. P2e is always last and requires an explicit CEO sign-off.

## Estimated sizing (implementation agents use these as rough budgets)

| Slice | Code delta | Test delta | Complexity |
|---|---|---|---|
| P2a | ~1,500 lines added (panel + 7 sections + migration) | ~400 lines | Medium-high — lots of field wiring |
| P2b | ~250 lines (endpoint + orchestrator + preset bar + modal) | ~150 lines | Medium |
| P2c | ~30 lines (header button + modal wiring) | ~50 lines | Low |
| P2d | ~200 lines net (+ rewrite - deletion) | ~100 lines | Medium |
| P2e | ~900 lines removed (StageSettingsDialog + orphans) | ~50 lines | Low |

Totals: roughly +1,030 lines production code over the 5 slices (after netting out P2e's large deletion), plus ~750 lines of tests.
