# Phase 2 — ProjectSettingsPanel (design doc)

**Status.** Design shipped 2026-04-21. Approved by CEO in plan-mode review. Implementation slices (P2a–P2e) to follow via fresh plan cycles.
**Branch.** `system-audit` (local).
**Output of this slice.** Design markdown + interactive wireframe. No production code changes.

---

## What this covers

A single shared `ProjectSettingsPanel` replaces the current `StageSettingsDialog` on the project detail page AND adds a new entry point via a gear icon in the Dex HQ project-chat session header. Seven pills, four whole-panel presets, three new nullable columns on `projects` (or two if **Open Decision A** lands on the `notification_preferences` path). Writes only to existing three tables: `projects`, `project_stage_settings`, `authority_rules` — plus possibly `notification_preferences` depending on A.

---

## Sub-docs (read in this order)

| # | File | Read time | Purpose |
|---|---|---|---|
| 01 | [`01-context-and-goals.md`](./01-context-and-goals.md) | 3 min | Why this slice exists. Success criteria. What's explicitly out of scope. |
| 02 | [`02-panel-architecture.md`](./02-panel-architecture.md) | 5 min | Shared component shape + two entry points + modal handling + sub-component file layout. |
| 03 | [`03-pills.md`](./03-pills.md) | 7 min | **Most substantive.** All 7 pills — fields, write targets, Phase 2 vs Phase 3 split, `auto_run_qa_fixes` new CEO surface, `force_manual` visual warning. |
| 04 | [`04-presets.md`](./04-presets.md) | 4 min | Four bundle definitions (Production / Smoke / Background / Off-hours). Engine pins excluded (orthogonal). CEO locks exact values in doc review. |
| 05 | [`05-migration.md`](./05-migration.md) | 3 min | P2a → P2e sequence. Both `StageSettingsDialog` mount sites tracked. Parity checklist vs today's dialog + ProjectsTab. |
| 06 | [`06-backend-contract.md`](./06-backend-contract.md) | 4 min | Endpoints reused. Migration shape (conditional on Open Decision A). New `apply-preset` endpoint. Ledger expectations. |
| 07 | [`07-phase-boundaries.md`](./07-phase-boundaries.md) | 2 min | What Phase 2 writes storage-side vs what Phase 3 wires resolver/consumer-side. Column-to-resolver mapping. |
| 08 | [`08-implementation-slices.md`](./08-implementation-slices.md) | 3 min | P2a–P2e breakdown — what each slice ships, dependencies, acceptance tests. |

## Wireframe

- [`wireframes/index.html`](./wireframes/index.html) — interactive HTML. All 7 pills render; preset bar works; mobile media queries snap. Uses PS design tokens from `docs/project-studio/design-system.md`.
- [`wireframes/styles.css`](./wireframes/styles.css) — shared token palette + layout.

---

## CEO decisions locked (2026-04-21 and 2026-04-22)

| # | Decision | Locked value |
|---|---|---|
| 1 | Preset bundle values | Locked per [`04-presets.md`](./04-presets.md). Smoke adjusted (2026-04-22): autonomy `supervised → autonomous`, timeout `30m → 45m`. Production / Background / Off-hours as originally proposed. |
| 2 | Pill order | General / Engine pins / QA / Notifications / Reports / Integrations / Danger zone |
| 3 | `apply-preset` endpoint in Phase 2b | Ship it — single-POST bundle application |
| 4 | Dex HQ > Projects tab deprecation | Soft-deprecate P2d, hard-remove P2e after parity confirmation |
| 5 | Authority overrides subsection | Under General pill (not its own pill) |
| A | Notifications storage strategy | **A2** — reuse existing `notification_preferences` `scope='project'` rows; no new column; dispatcher already consults |
| — | Presets scope | Workflow knobs only; **engine pins excluded** (orthogonal per-project choice) |
| — | Notifications in presets | Yes — each preset sets a notification profile via A2 writes |

All design decisions are now locked. Implementation slices P2a–P2e can proceed.

## Per-slice ceremony (CEO-approved 2026-04-22)

| Slice | Ceremony |
|---|---|
| P2a | Full plan-mode cycle — large migration, ~1500 lines, 7 new section files, new write paths |
| P2b | Short plan cycle — new endpoint + orchestrator + rollback semantics |
| P2c | Skip plan mode — execute directly from design (30-line ChatPanel edit with session-type guard) |
| P2d | Short plan cycle — ProjectsTab rewrite + site #2 removal + URL-param escape |
| P2e | Skip plan mode — deletion sweep; grep-check confirms cleanliness |

---

## Cross-references

- Handoff context: `../../audit/handoff-2026-04-21.md` Phase 2 section.
- Open issues this touches: #001b residual (QA block mode), #003 (here.now publishing), #004 (notification_preferences global force-Telegram), #012 (reports mode), #016 (chat intent-consumer layer).
- Prior phase slices: L5a unified resolver (`../../audit/open-issues.md` #014/#015), L5 QA block flow, L7 Report tab docs listing.

## Who reads what

- **CEO** — read 00 (this file), 03 (pills), 04 (presets), wireframes. That's the approval surface.
- **Implementation agent (P2a)** — read everything. Implementation blocks on Open Decision A being locked.
- **Future maintainers** — 02 (architecture) + 07 (phase boundaries) explain the "why" so enum extensions don't accidentally create drift.

_Design completed 2026-04-21 on branch `system-audit`._
