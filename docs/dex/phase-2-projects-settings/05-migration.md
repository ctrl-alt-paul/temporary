# Migration plan

Soft-deprecate first, hard-remove once parity confirmed. Two `StageSettingsDialog` mount sites to retire, both by P2e.

## The two mount sites

1. **`src/features/project/ProjectDetailPage.tsx:568-570`** — breadcrumb Settings button on project detail page. Retired at **P2a**.
2. **`src/features/dex/settings/ProjectCard.tsx:116-122`** — "Stage Settings" button inside each Dex HQ Projects tab card; opens the same dialog inline. Retired at **P2d**.

Both sites import `StageSettingsDialog` from `src/features/project/StageSettingsDialog`. `rg 'StageSettingsDialog' src/` post-P2e must return zero matches.

## Slice sequence

### P2a — Panel shell + migration + 4 pills wired, 3 pills mode-selectors

- New file: `src/features/project/settings/ProjectSettingsPanel.tsx`.
- New sub-components under `src/features/project/settings/sections/`.
- DB migration: nullable columns per Open Decision A outcome (2 columns if A2, 3 if A1/A3). See `06-backend-contract.md`.
- Mount `ProjectSettingsPanel` at project detail page site #1, wrapping in `<Modal className="max-w-4xl h-[85dvh] flex flex-col">` (Modal has no `4xl` size preset; fixed `h-[85dvh]` instead of `max-h` cap to prevent shrinking on tabs with few fields — CEO feedback 2026-04-22).
- StageSettingsDialog kept in tree; accessible from the panel footer "Open legacy dialog" link.
- Pills wired in P2a: General (full), Engine pins (full), Integrations (full, ports `GitHubDocsTab`), Danger zone (full, lifts `ToolPermissionsSection`).
- Pills with mode-selectors but Phase-3-pending resolver: QA, Notifications (if A1/A3), Reports.
- If Open Decision A lands on A2: Notifications pill is fully wired in P2a (no Phase-3-pending label).

### P2b — Preset endpoint + UI

- New endpoint `POST /api/pipeline/projects/:id/apply-preset`.
- New UI: sticky preset bar + preview diff modal.
- Audit events: `PRESET_APPLIED`, `PRESET_PARTIAL`.

### P2c — Gear icon in Dex HQ chat header

- Edit `src/features/dex/components/ChatPanel.tsx` — append Settings button to header flex row (line 177-202 area).
- Guard: `session.type === 'project' && session.project_id`.
- Mount `ProjectSettingsPanel` in `<Modal className="max-w-4xl h-[85dvh] flex flex-col">` on click (same geometry as site #1).
- No change to chat message query / streaming behaviour.

### P2d — Soft-deprecate Dex HQ > Projects tab + remove StageSettingsDialog site #2

- Rewrite `src/features/dex/settings/ProjectsTab.tsx` to show a simple "Projects overview" (name + autonomy badge + deep-link into the new panel via `<Link to={/projects/:id?settings=open}`} />`).
- Remove the inline mount of `StageSettingsDialog` at `ProjectCard.tsx:116-122`. The "Stage Settings" button becomes a deep-link to the new panel.
- Keep the full old card reachable at `?legacy=1` as insurance. CEO can flip back if regression surfaces.
- Update any imports of `AuthoritySection`, `SchedulingSection`, etc. — if they're only consumed by the soft-deprecated card, delete; if they're lifted into new-panel sections, keep.

### P2e — Hard-remove StageSettingsDialog + legacy escape hatches

- Delete `src/features/project/StageSettingsDialog.tsx`.
- Delete the `?legacy=1` escape in ProjectsTab.
- Delete the "Open legacy dialog" footer link in ProjectSettingsPanel.
- `rg 'StageSettingsDialog' src/` must return zero matches.
- Delete any orphaned sub-components that were used only by the old dialog (e.g. `ProjectDexSettings`, depending on whether its contents moved to General).
- Only run this slice once CEO confirms ≥ 2 weeks of using the new panel without regression reports.

Each P2x has its own plan-mode cycle; this doc is the sequencing spec.

## Parity checklist

Every per-project knob available today must have a landing pill in the new panel. Track each item below; a missing line = design gap.

### From today's `StageSettingsDialog` (5 tabs)

| Today | → | Phase 2 destination |
|---|---|---|
| Engine & Model — project default engine + model + per-stage engine/model override | → | Engine pins pill |
| Engine & Model — chat engine + review engine selectors | → | Engine pins pill (keep accessible) |
| Approvals — per-stage approval_mode | → | Engine pins pill (table column) |
| Approvals — per-stage QA bug routing | → | QA pill |
| Approvals — per-stage wireframe mode (design only) | → | Engine pins pill (design row) |
| Execution — task timeout toggle + minutes + preset buttons | → | General pill |
| Execution — auto-retry toggle + max | → | General pill |
| GitHub & Docs — GitHub repo, push enabled | → | Integrations pill |
| GitHub & Docs — Create README Update Task button | → | Integrations pill |
| Dex — autonomy mode selector | → | General pill |

### From today's `ProjectsTab` / `ProjectCard` (Dex HQ)

| Today | → | Phase 2 destination |
|---|---|---|
| Autonomy mode | → | General pill (same field, same endpoint) |
| 6 authority overrides (three-state pills per action) | → | General pill > Authority overrides subsection |
| Tool allowlist (per-project danger-zone overrides) | → | Danger zone pill |
| Scheduling policy (reschedule_buffer, max, slot) | → | General pill |
| "Project" link → `/projects/:id` | → | Kept (points to project detail page header) |
| "Stage Settings" button → `StageSettingsDialog` | → | Removed at P2d; replaced with deep-link to new panel |

### Net additions (not in either surface today)

| New field | Pill | Reason |
|---|---|---|
| QA block mode (`pause_until_authority` / `auto_fix`) | QA | Closes #001b residual; resolver wires in Phase 3 |
| `auto_run_qa_fixes` authority grant | QA | Promotes existing backend action to CEO UI |
| Notification mode | Notifications | Closes #004; storage depends on Open Decision A |
| Reports mode | Reports | Closes #012; resolver wires in Phase 3 |
| Presets (4 × bundles + preset bar) | Panel-wide | CEO-driven one-click bundle application |
