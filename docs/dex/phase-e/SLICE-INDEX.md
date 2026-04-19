# Phase E — Remaining Slice Index

**Branch:** `phase-e-dex-intelligence` (54 commits ahead of `main` at slice-1 close)
**Status dates:** slice 1 closed 2026-04-18 (commits `1a546be` + audit `220f6e4`)

This file is the entry point for every fresh session that continues Phase E. **Read this first**, then open the specific slice doc for the work you're picking up.

## Hard rules every session must follow

1. **READ THE SPEC BEFORE CODE.** Previous sessions drifted significantly by writing code based on assumptions. Every slice doc lists specific spec files + section numbers. Open them. If the spec contradicts what you're about to write, the spec wins unless CEO explicitly says otherwise — and an explicit CEO override gets recorded in the slice doc as a design-drift entry.
2. **DOCS WILL BE WRONG. Verify against the repo before you code.** Slice 2 alone found: `docs/agent-references/coding-standards.md` indexed but missing from disk; Dex agent at `/main/` not `/dex/` as spec says; `server/routes/projects.js` assumed to exist when it doesn't; spec column `kind` when the real column is `definition_type`. Before writing against a doc, spot-check the five or six things it asserts:
    - `ls` the paths it names.
    - `Grep` for the functions, constants, routes, endpoints it references.
    - `sqlite3 <db> ".schema <table>"` for column names — never trust the spec here.
    - `systemctl --user is-active mission-control-dev.service` for service health.
    If repo reality differs from spec, update the spec inline in the same commit and note it. Don't silently adapt.
3. **Grep before you write.** Before a new route, service, component, or constant, grep for a nearby pattern and for any duplicate that can be consolidated. Slice 2 found `DEPARTMENT_ROLE_MAP` + `SPECIALIST_LABELS` duplicated across two server files; lifted into `server/constants/specialistMap.js` as part of the task-card commit.
4. **Check the branch + service before starting.** `git branch --show-current` must return `phase-e-dex-intelligence`. `systemctl --user is-active mission-control-dev.service` must return `active`. Restart if not.
5. **Don't merge to main** without CEO say-so. Everything stays on the branch.
6. **Commit per-sub-slice.** Each acceptance criterion that's independently verifiable gets its own commit. No mega-commits — they make revert painful and make CEO course-corrections expensive.
7. **Ledger every mutation.** New `PUT` / `DELETE` / `POST` routes that change DB state call `logAudit(...)` from `server/repos/auditRepo.js`. Gives you a revert trail and CEO-activity feed for free.
8. **Verify end-to-end before every commit.** Typecheck clean (`npx tsc --noEmit`) + the relevant backend tests pass (`npx vitest run <file>`) + dev service boots clean + a live curl round-trip against the new endpoint. Skip any of these at your peril.
9. **CEO course-corrections are authoritative.** When CEO changes direction mid-slice (slice 2 had three), capture it as a "§4 CEO-driven deviations" subsection in the slice doc so the next session reads the story, not just the diff.
10. **If you're not sure, ask.** Slice 2 asked twice before coding (Option A/B/C for form extraction; which three authority toggles). Both saved a revert.

## Opening prompt (copy into every fresh session)

> We're continuing Phase E on branch `phase-e-dex-intelligence`.
> Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`.
>
> READ THESE IN ORDER BEFORE ANY CODE:
> 1. `docs/dex/phase-e/SLICE-INDEX.md` — this file, especially "Hard rules every session must follow" and the previous-drift history
> 2. `docs/dex/phase-e/slice-<NN>-<name>.md` — the slice doc, end to end, including §3 mistakes + §8 research-first items
> 3. Every file listed under "MUST READ FIRST" in that slice doc
>
> REFRESH ON STANDARDS (required):
> - `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md`
>
> VERIFY ENVIRONMENT:
> - `git branch --show-current` must return `phase-e-dex-intelligence`
> - `systemctl --user is-active mission-control-dev.service` must return `active`
> - If service is red, `systemctl --user restart mission-control-dev.service`
>
> DO NOT START CODING until you've:
> (a) read SLICE-INDEX + the slice doc + the spec files it flags;
> (b) confirmed with me which sub-acceptance-criterion to start on;
> (c) performed the §8 research-first items so you're not guessing;
> (d) spot-checked the five or six most load-bearing claims the spec makes against repo reality (file paths, column names, existing functions, route files). Docs will be wrong — see Hard Rule #2.
>
> Commit per-sub-slice. Flag CEO-driven deviations in the slice doc's §4 as
> you go. Ask before coding if the spec is ambiguous.

## Slice map

| # | Slice | Doc | Status | Depends on | Rough size |
|---|---|---|---|---|---|
| 1 | Authority wiring + reschedule + plan rationale | — | **DONE** (`1a546be` + `220f6e4`) | — | shipped |
| 2 | UI + visibility pass | `slice-02-ui-visibility.md` | **DONE** (`359a7df` → `6b1712d`, 8 commits, 2026-04-19) | slice 1 | shipped |
| 3 | §13 Dex Guide maintenance | `slice-03-dex-guide.md` | pending | slice 2 (prompt storage decision) | medium |
| 4 | §11-B credits forecast + retention | `slice-04-credits.md` | pending | — (independent, unblocks §09 accuracy) | medium |
| 5 | Reviews + specialist personas + prompt editor + cadence UI | `slice-05-review-project.md` | pending | — | 2–3 days (combined with ex-slice-5.5) |
| 5.6 | §10 §6 + §7 Proposals UI pass | `slice-05.6-proposals-ui.md` | pending | slice 5 | medium |
| 6.5 | End-to-end smoke harness (Flavour B) | `slice-06.5-e2e-harness.md` | pending | slices 1–6 | medium |
| 6 | §10 §5.6 Completion "Want me to review?" | `slice-06-completion-hook.md` | pending | slice 5 | small |
| 7 | §10 §5.2 `audit_ps` composite | `slice-07-audit-ps.md` | pending | — | medium |
| 8 | §10 §5.5 Autonomous cadence monitor | `slice-08-autonomous-cadence.md` | pending | slices 5 + 7 | small |
| 9 | §07 UI parity remainder | `slice-09-ui-parity.md` | pending | — (can interleave with others) | medium |
| 10 | §06 coding-standards validators | `slice-10-coding-validators.md` | pending | — | small |
| 11 | §05 Notifications & Receipts | _slice doc TBD_ | **placeholder** | — | large |

## Recommended order

Spec dependencies first; user-facing UX before infra polish; non-user-facing validators last.

1. **Slice 2** (UI + visibility) — unlocks the "Gloworm-flow CEO experience" (authority toggles, who ran what, specialist prompts). **Shipped 2026-04-19.**
2. **Slice 4** (credits forecast) — §09 planner currently runs blind. Makes plan cost estimates real. **Shipped 2026-04-19.**
3. **Slice 5** (review_project composite + specialist personas + prompt editor + cadence UI — bundled). **Shipped 2026-04-19.**
4. **Slice 5.6** (Proposals UI pass — §10 §6 + §7). Pulled forward from an orphaned spec section caught during slice-05 audit; CEO's "fix it once" principle means we ship §6.1–§6.6 + §7 before slice 6 adds more review volume.
5. **Slice 6** (completion hook) — depends on 5; ideally runs AFTER 5.6 so the proposals it surfaces display correctly.
6. **Slice 7** (`audit_ps`).
7. **Slice 8** (autonomous cadence) — depends on 5 + 7.
8. **Slice 11** (§05 Notifications & Receipts) — orphan spec identified 2026-04-19; 13-section scope including event remap + new Phase E events (`credits.low`, `credits.exhausted`, `cost.drift`, `plan.delayed`) + bundling + task-level preferences + decision-records-as-receipts. Needs its own slice doc.
9. **Slice 3** (Dex Guide maintenance) — deliberately LAST to avoid rewriting Guide copy while features are moving. Populates once everything is real.
10. **Slice 9** (§07 UI parity remainder) — interleave earlier pieces as they unblock work, finish the rest here.
11. **Slice 10** (coding-standards validators) — last; self-contained.

## Orphan specs (identified 2026-04-19 audit)

These Phase E specs had no slice doc before the audit. Status now:

- **§05 Notifications & Receipts** — placeholder slice 11 added above. No doc written yet; scope ≈ 1 week.
- **§10 §6 + §7 Proposals UI** — became slice 5.6 (above).
- **§02 Manual vs Orchestrated** — architectural; foundation already implicit in slices 1–4. No feature slice needed; a verification pass against §02 §8 acceptance checks could close it if ever in doubt.
- **§12 Migration & Rollout** — release/rollout meta-doc, not a feature spec. No slice needed.

## Previous-session history (read before slice 2 — now shipped, but drift patterns still relevant)

> Slice 2 ships 7 commits (`359a7df` → `0f6752a`, 2026-04-19). See
> `slice-02-ui-visibility.md` §4 for a per-commit map and a note on
> three CEO-driven deviations from the original spec:
> (1) no StageSettingsForm extraction — link-out instead;
> (2) three authority toggles → six (grouped);
> (3) global authority editor restored on the Danger Zone tab, not a
> dedicated Authority tab — enforces the Danger Zone = global,
> Projects = per-project mental model.


Three distinct drifts occurred during slice 1 and its precursors. A fresh session needs to know what was tried, what didn't stick, and why — so these failures don't recur.

### Drift #1 — Removed `approve_gate` from `never_allowlistable`

- When: 2026-04-18 Gloworm 2.1 retro, commit `1a977e4` (reverted in `28a7467`).
- What happened: CEO feedback wanted Dex to auto-approve gates under allowlist. I removed `approve_gate` from `never_allowlistable` in `dangerZoneGate.js` and migration 081.
- Why it was wrong: misread the intent. Spec 05 §9 + 08h §3.1 say `approve_gate` is never-allowlistable via the danger-zone list. Per-project override is done via `authority_rules` (phase-e/01 §2), not the allowlist. Two separate mechanisms.
- Resolution: re-reverted in `28a7467`. `approve_gate` stays never-allowlistable via the danger-zone allowlist. Per-project grants happen through `authority_rules`.

### Drift #2 — Three-state stage approval (`force_manual`)

- When: 2026-04-18 Gloworm 2.1 slice 3, commits `1a977e4` + `60689f8`.
- What happened: Added `force_manual` as a third approval_mode so `manual` could be "overridable by allowlist" and `force_manual` could be "always CEO".
- Why it was wrong: Spec 08 §6.2 defines two states only (auto/manual). Manual always queues CEO regardless of allowlist — the allowlist governs OTHER tools. The override mechanism the CEO wanted IS authority_rules, not a stage enum.
- Resolution: reverted in `28a7467`. `force_manual` kept as legacy alias that `resolveStageApproval` normalises to `manual`. Two states canonical. If a DB row still says `force_manual`, backend treats it as `manual`.

### Drift #3 — Three silent bugs in plan preview render (slice-1 audit)

- When: caught 2026-04-18 during the slice-1 double-check, fixed in `220f6e4`.
- `dex_messages.updated_at` column doesn't exist. Background rationale refresh UPDATE included it, threw silently.
- `decision.role` isn't set by the tier resolver; rule-based rationale fell back to the literal string "Specialist".
- `decision.rationale` is an ARRAY of signal strings but was coerced with commas — unreadable prose.
- Resolution: `draftPlanBuilder.buildPlanTask` now embeds `task.role` + `task.task_type` + sets `decision.role`. `rationaleService.ruleBased` joins the array with `; ` and maps role→specialist name via SPECIALIST_LABELS. The UPDATE drops the missing column.

## Invariants carried forward (don't break these)

From slice 1 + earlier work — still load-bearing, don't regress:

- `scheduled_at` is a **hard floor** for task-type plan rows. Early finish never pulls the next row forward (slice-1 cascade fix).
- `next_run_at` on a plan row must be set at materialisation time (planMaterialiser) AND respect the `scheduled_at` floor via `COALESCE` in `getDueJobs`.
- `authority_rules` resolves most-specific first (project+role+action > project+action > role+action > global+action). `authorityService.resolve` returns `resolution='escalate'` as fail-closed default.
- `reviewDeliverable` is idempotent — a second approve on an already-approved deliverable is a no-op.
- `approve_gate` + `send_back_stage` stay in `never_allowlistable` in the danger-zone JSON. CEO uses `authority_rules` for per-project grants.
- `force_manual` stage rows render as `manual` — don't reintroduce a third state.
- Deliverable auto-approve precedence (spec 08 §6.2 + phase-e/01):
  1. `authority_rules(project, dex, approve_deliverable_when_stage_manual) = auto` → auto
  2. Else stage `approval_mode='auto'` → auto
  3. Else → queue CEO
- Plan-row gate check (slice 1): predecessor task must be `status='done'` (deliverable approved) AND project.stage must match task.stage. On block, defer by `projects.reschedule_buffer_min` up to `projects.max_reschedule_attempts` times, then pause remaining siblings.

## Where things live

- Spec source-of-truth: `docs/dex/` + `docs/dex/phase-e/`. If code contradicts spec and spec is right, change the code.
- Live DB: `server/data/project-studio.db`.
- Migrations dir: `server/db/migrations/` — latest is `084_authority_and_reschedule_plumbing.sql`.
- Authority rules live in table `authority_rules`; see migration 073. Resolver at `server/services/dex/authorityService.js`.
- Dex persona prompt lives in `dex_settings.persona_prompt` (migration 082 is current).
- Pre-existing test flake: `phase5-orchestrator.test.ts > should have 18 migration files` — the test NAME says 18 but asserts `toHaveLength(41)`; actual is 85+. Stale test, not a regression. Someone should update the expectation to `>= 41` or delete it.

## How to build a new slice doc

Template lives at `slice-TEMPLATE.md`. Every slice doc has these eight sections in this order:

1. MUST READ FIRST — specific spec files + sections (hard requirement)
2. Opening prompt for the fresh session (copy-pasteable)
3. Mistakes we made last time — don't repeat
4. What's shipped (cross-linked to commits)
5. What this slice ships — acceptance criteria as checkboxes
6. Files you'll touch (with line numbers where known)
7. Tests to add
8. Known gotchas / research-first items

If a section doesn't apply, explicitly say "N/A — first slice of this area" instead of omitting it.
