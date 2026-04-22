# Context and goals

## Problem

Per-project controls in Mission Control live in two places today, with partial overlap and awkward navigation:

- **`StageSettingsDialog`** (`src/features/project/StageSettingsDialog.tsx`, 858 lines). Opened from the Settings button on the project detail page breadcrumb. Five tabs: Engine & Model, Approvals, Execution, GitHub & Docs, Dex. Mixes per-stage knobs (engine, approval mode, wireframe mode, QA routing) with project-wide knobs (build_engine, default_model, timeout, auto-retry, autonomy mode, GitHub repo).
- **Dex HQ Settings → Projects tab** (`src/features/dex/settings/ProjectsTab.tsx` + `ProjectCard.tsx`). Per-project card per row: autonomy mode, seven CEO-governable authority overrides (the original six plus `auto_run_qa_fixes`, promoted 2026-04-22), tool-allowlist overrides, scheduling policy (reschedule buffer/max/slot), plus a *second* "Stage Settings" button that opens the same `StageSettingsDialog` inline.

CEO has to remember which knob lives where. "Approve deliverable when stage manual" is in the ProjectsTab card. Per-stage approval mode is in the dialog's Approvals tab. Scheduling is in the card. Task timeout is in the dialog's Execution tab. The split is not intuitive.

## Goal

Ship **one shared `ProjectSettingsPanel`** used from two contexts:

1. **Project detail page** — replaces `StageSettingsDialog` mount at `ProjectDetailPage.tsx:568-570`. Same button, same trigger.
2. **Dex HQ project-chat header** — new gear icon at the right end of the `ChatPanel` header row (`ChatPanel.tsx:177-202`). Rendered only when `session.type === 'project'` AND `session.project_id` is set.

Seven pills: General, Engine pins, QA, Notifications, Reports, Integrations, Danger zone. Four whole-panel presets: Production, Smoke, Background, Off-hours.

## Non-goals (explicit — Phase 3+)

- **Per-project reports-mode resolver wiring.** Phase 2 stores `projects.reports_mode`; Phase 3 (#012) extends `gateService.js:138` to consult it.
- **Per-project QA-block-mode resolver wiring.** Phase 2 stores `projects.qa_block_mode`; Phase 3 (#001b residual) wires `routeQaRecommendation` to consult it.
- **here.now publishing tool** (#003). Placeholder slot in the Integrations pill; the actual toolbelt tool is a separate slice.
- **Chat intent-consumer layer** (#016). The gear icon gives CEO UI control; chat-typed "pin engine for this project" intents are still unrouted.
- **Historical settings migration.** Projects created before Phase 2 keep their existing values; new columns default to NULL which preserves current behaviour. Preset application is opt-in per project.
- **Visual polish / Phase 3 UI work.** First-pass layout with PS tokens; no animation easings, no illustrated empty states, no theme variants. That's Phase 3 visual-system work.

## Success criteria

After Phase 2 ships all P2a–P2e implementation slices, the following is true:

1. `ProjectSettingsPanel` is the ONLY surface CEO uses for per-project configuration.
2. `StageSettingsDialog.tsx` is deleted from the repo; `rg 'StageSettingsDialog' src/` returns zero matches.
3. Dex HQ Settings → Projects tab shows a read-only "projects overview" (name + autonomy badge + deep-link to the panel); per-project editing happens via the panel.
4. The gear icon in ChatPanel header opens the panel in a modal.
5. Four presets can be applied via a single click (preview diff + confirm + single POST).
6. No regression in the unified `resolveExecutionContext` cascade — every downstream consumer (scheduler, heartbeat, pipelineExecutor, taskRunner) continues to see identical decisions for identical inputs.

## What "Phase 2" means across slices

This design doc is the output of the Phase 2 *planning* slice. The Phase 2 *implementation* is five sub-slices:

- **P2a** — Panel shell + migration + fields for General, Engine pins, Integrations, Danger zone pills. QA / Notifications / Reports pills wire their mode selectors.
- **P2b** — `apply-preset` endpoint + preset bar UI + preview-diff modal.
- **P2c** — Gear icon in ChatPanel header.
- **P2d** — Soft-deprecate Dex HQ Projects tab; remove second StageSettingsDialog mount (the one inside `ProjectCard.tsx:116-122`).
- **P2e** — Remove `StageSettingsDialog.tsx` entirely after CEO confirms parity.

Each P2x has its own plan-mode cycle. This design doc is the spec they execute against.
