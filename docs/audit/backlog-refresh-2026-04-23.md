# Backlog refresh — 2026-04-23

**Scope.** Re-audit of every "open" / "in progress" claim across `open-issues.md` + `modularity-map.md` + `SLICE-INDEX.md` + handoff addenda, verified against `git log`, `sqlite3 server/data/project-studio.db`, and code reads on branch `system-audit` (tip `12e797b`).

**Outcome.** 7 verified-still-open issues + 5 newly-surfaced issues + 3 stale status rows to flip + 2 modularity-map rows drifted past cap + Phase E SLICE-INDEX status column stale for 5 slices. Doc-only session — zero production code touched.

---

## 1. Verified unresolved issues — ranked

Current severity shown; recommended slice is the one that should actually land the fix.

| # | Sev | One-line | Recommended slice | Size |
|---|---|---|---|---|
| #003 | 🔴 | `here.now` CLI shell-out fails silently on publish tasks; no `publish_static_site` tool registered in `server/services/dex/toolRegistry/` | **L9 bundle** (notification + publish hygiene) | small-medium |
| #004 | 🟡 | Global `notification_preferences` row `{app:true,telegram:true}` with no `event_type` still forces Telegram on every unmasked event (`stage.standup`, `stage.report_posted`, `plan.chain_paused`) | **L9 bundle** (= Phase 3c) | small |
| #I01 | 🟡 | Investigation: Dex HQ project-chat vs Notifications-tab scoping; blocks full consolidation of #005 | **Standalone research note** (no code) | small (research only) |
| #017 | 🔵 | `ProjectDexSettings` "Max concurrent sub-agents" input has no save path; `projects.max_concurrent_agents` column does not exist | Dedicated micro-slice (after L9) | small |
| #016 | 🔵 | `parseIntent` has zero production callers; chat-typed intents (`pin_engine`, `complete_project`) die silently | Chat-intent consumer slice — Phase 2+ | medium |
| #008 | 🔵 | `ProjectDetailPage.refetchInterval` returns `false` between tasks; stale UI until next task fires | CEO UX micro-slice | small |
| #014 | 🟡 | Execution-path drift (pipeline vs scheduler vs heartbeat vs manual) | **ALREADY FIXED — L5a `bac81da`**; status line stale | Doc flip only |
| #015 | 🔵 | `force_manual` not consistently honoured by authority resolver | **ALREADY FIXED — L5a `bac81da`**; status line stale | Doc flip only |

### Newly-surfaced — never logged before today

| # | Sev | One-line | Recommended slice | Size |
|---|---|---|---|---|
| **#018** | 🟡 | Stuck smoke project `a9b2a847-7ac4-4eea-8767-6515d75a1301` has 4 `work_queue` rows with `status='scheduled'` + NULL `scheduled_at` + NULL `next_run_at` → invisible to scheduler forever. Exact silent-stuck class Phase 3b closed. Predates the Phase 3b code or slipped through a different path (likely the pre-dedup materialiser race that created the project). | Ops cleanup + root-cause replay | small |
| **#019** | 🔵 | `PLAN_CHAIN_PAUSED` posts **two** chat messages per event: dex-role brief via `chainFailureService.emitChainPaused` → `sessionService.addMessage` AND assistant-role template via `notificationDispatcher.deliverChat` (rule `plan.chain_paused` has `chat:true`). CEO sees duplicates in project chat. | **L9 bundle** | small |
| **#020** | 🔵 | Preset-vs-harness autonomy drift. `seedSmokeProject` hardcodes `projectRepo.updateField(..., 'dex_autonomy_mode', 'supervised')` (`server/services/dex/e2eSmokeService.js:116`); Smoke workflow preset in `dex_settings.workflow_presets` declares `autonomy: 'autonomous'`. Two sources of truth, different behaviour depending on which path mounts the smoke. | **L9 bundle** | small |
| **#021** | ⚪ | Dead reference: `draftPlanBuilder.js:283` reads `task.role_override` but tasks table has no `role_override` column (only `engine_override` + `model_override`). Falls through to `roleForDepartment(department_id)`. Harmless; cosmetic. | Bundle with next planBuilder touch | trivial |
| **#022** | 🔵 | `completionReportService.gatherStats` tier distribution always `{1:0, 2:0, 3:0}` for openclaw-gateway / ceo_manual tasks because `decision_json.chosen.tier=null`. Confirmed by sampling `task_run_attempts.decision_json`. Stage + final reports silently mislead CEO about tier usage. | Small follow-up to Phase 3a | small |
| **#023** | ⚪ | Watch-list addition: `qaBugRoutingService.js` at 633 lines + `gateService.js` at 591 lines; both grew in Phase 3a + smoke-race-fix slices and now sit in the "approaching 700-cap" band. Not in the current modularity-map watch list. | Modularity-map doc edit | trivial |

## 2. Stale status rows — `open-issues.md` flips

| Issue | Current status line | Truth | Action |
|---|---|---|---|
| #014 | "Status: open" | Resolved by L5a `bac81da` — `stageSettings/executionContext.js` is the single resolver, `approval.js:32` short-circuits `force_manual`. Commit `bac81da` exists; tests `stage-settings-resolver` pass. | Flip to ✅ resolved 2026-04-21. |
| #015 | "Status: open" | Same commit resolves — `approval.js:31-33` comment: *"#015 — hard lock. force_manual beats authority."* | Flip to ✅ resolved 2026-04-21. |

Both already documented as resolved in `modularity-map.md` row for L5a; only `open-issues.md` body was never swept. These are the drift items the BACKLOG-AUDIT-KICKOFF doc was written to catch.

## 3. Verified pending slices — ranked

### Phase 2 implementation

| Slice | Status | Gating |
|---|---|---|
| P2a | ✅ `b39c5b8` → `cdc2abf` + 5 CEO follow-ups `ae2f458` → `7ef3924` | — |
| P2b | ✅ `85ec9c5` → `906eb23` | — |
| P2c | ✅ `6645972` | — |
| P2d | ✅ `07da362` → `bff6011` | — |
| **P2e** | **pending** | Gated on ≥ 2 weeks of real panel usage without regression. Earliest 2026-05-06. Acceptance = `rg 'StageSettingsDialog' src/` returns 0. Skip plan mode per design doc. |

### Phase 3 slices

| Slice | Status | Notes |
|---|---|---|
| Phase 3a (reports_mode resolver) | ✅ `077c8f8` → `9f8d2ed` + smoke harness wiring `e0ab866` | Closes #012 |
| Phase 3b (scheduler upstream-failure) | ✅ `96d863d` → `d48be0b` (5 commits) | Closes the silent-stuck class |
| **Phase 3c** | **pending** | = #004 cleanup. Fold into L9 bundle (see §4). |
| **#001b residual** | **pending** | QA auto-resume default + smoke-harness Smoke-preset alignment. Small, independent. |
| **#003** | **pending** | `publish_static_site` toolbelt tool. Fold into L9 bundle. |

### Phase E remaining (after SLICE-INDEX flip — see §5)

| Slice | Status | Notes |
|---|---|---|
| 3 Dex Guide maintenance | pending | Deliberately LAST per CEO — wait for Phase 2 + 3 + refactors to stop moving. |
| 7 `audit_ps` composite | pending | Medium. No dependency. |
| 8 Autonomous cadence monitor | pending | Depends on 5 + 7. 5 is ✅ in git history, so only 7 blocks it. |
| 9 UI parity remainder | pending | Interleave-able. |
| 10 Coding-standards validators | pending | Small, self-contained. |
| 11 Notifications & Receipts | placeholder | 13-section scope; no slice doc. Folds in #004 + receipts-as-audit ideas. |

### Backend modularity — next-up refresh

| # | File | Current lines | Status | Priority |
|---|---|---|---|---|
| **M6** | `workQueueService.js` | **737 (was 675 → OVER 700 cap after Phase 3b)** | open — priority bumped | small; now mandatory |
| M5 | `projectService.js` | 878 | open | small-medium |
| M7 | `cliTaskRunner.js` | 753 | open | medium |
| M8 | `cliEngineService.js` | 656 | open | small-medium |
| M9 | `costService.js` | 646 | open | small |
| M10 | `dex/e2eSmokeService.js` | **680 (was 591 — grew 15 % across smoke race-fix + pin fidelity)** | open | small |

New watch-list rows (under cap but tracked):

| File | Lines | Trend | Note |
|---|---|---|---|
| `qaBugRoutingService.js` | 633 | grew in L5 qa_fix_of cascade | not in current map |
| `gateService.js` | 591 | grew in directAdvance race guard (`83008b0`) | not in current map |
| `dex/chainFailureService.js` | 449 | new Phase 3b | fine, but single-purpose — leave alone |
| `dex/completionReportService.js` | 479 | grew Phase 3a stage-ctx | fine |

### Frontend modularity (deferred — backend first)

| # | File | Current lines | Note |
|---|---|---|---|
| F1 | ChatPage.tsx | 1725 | worst offender |
| F2 | ProjectChatPage.tsx | 1128 | |
| F3 | GitOperationsDialog.tsx | 864 | |
| F4 | IdeasLabPage.tsx | 862 | |
| **F5** | **StageSettingsDialog.tsx (857)** | **DROPS OFF QUEUE — P2e deletes the whole file.** | |
| F6 | StageContent.tsx | 850 | |
| F7 | ScheduleDialog.tsx | 711 | |

### Test-health

| Slice | Status |
|---|---|
| T01 — 45-failure drift cleanup | open; dedicated slice; can run in parallel |

---

## 4. Recommended CEO-driven order — top 5 next slices

Ranked highest-value-first. Dependency-aware. Each entry explains what it unblocks + what it closes.

### Pick 1 — **Slice L9 — notification + publish + smoke hygiene bundle** (small-medium)

Bundles four small-to-medium fixes that all touch notification + toolbelt + smoke wiring. CEO's "fix it once" principle applies — shipping them as a bundle beats four micro-slices.

- **#003** — register `publish_static_site` toolbelt tool; update wireframe + launch playbooks to reference the tool not the CLI; stub surface already reserved on Integrations pill (`IntegrationsSection.tsx:88`).
- **#004** — delete the global `notification_preferences` catch-all row (migration + seed update) **or** invert `notificationDispatcher.js:166-168` merge so per-event rule defaults win over missing project prefs. Recommend option (a) — simpler, and the per-event `event_type`-scoped rows already exist as the opt-in path.
- **#019** — collapse `PLAN_CHAIN_PAUSED` chat duplication. Pick one surface: either (a) `chainFailureService` posts only, drop `chat:true` from the rule; or (b) notification template is the lead, strip the dex-role addMessage. Recommend (a) — the rich brief with alternatives is the one CEO actually acts on.
- **#020** — align `seedSmokeProject` to pull `autonomy_mode` from the Smoke preset definition rather than hardcoding `'supervised'`. One-liner once presets are consulted.
- Drive-by doc flip: `open-issues.md` #014 + #015 → ✅.

**Why pick 1.** Every item is a tiny surgical change that composes into one observable win — clean notifications + honest publishing path + consistent smoke behaviour. Closes four backlog items. No new abstractions.

**Blockers.** None. All four are independent of Phase 2 + in-flight refactors.

### Pick 2 — **Slice M6 — `workQueueService.js` split (NOW OVER CAP)** (small)

`workQueueService.js` is 737 lines after Phase 3b added the markFailed cascade. Above the hard 700-line cap per CLAUDE.md. Split into:

- `workQueueService.js` — barrel + init
- `workQueue/insert.js`
- `workQueue/dispatch.js`
- `workQueue/markFailed.js` (+ cascade helper)
- `workQueue/sync.js` (syncFailedRowsForTask etc.)

Drive-by while in this file: investigate + replay stuck project `a9b2a847` (#018) via the new retry/skip tools — pure hygiene check the Phase 3b recovery paths actually unstick the pre-existing row class.

**Why pick 2.** Hard-cap violation. Mandatory next refactor. Also proves Phase 3b's retry-tools on a real corrupted-state row without needing a fresh smoke.

**Blockers.** None.

### Pick 3 — **P2e — hard-remove StageSettingsDialog + legacy surfaces** (small; skip plan-mode)

Deletion sweep. Ships:

- `rm src/features/project/StageSettingsDialog.tsx`
- Remove `?legacy=1` branch in `ProjectsTab.tsx`
- Remove panel footer "Open legacy dialog" link
- Remove `ProjectDexSettings.tsx` (only consumer was StageSettingsDialog — closes #017 by deletion; max_concurrent_agents UI disappears rather than getting wired)
- `rg 'StageSettingsDialog' src/` acceptance

**Why pick 3.** Drops F5 off modularity queue entirely (857-line file gone, not split). Removes a confusing second-source-of-truth surface. Closes #017 the easy way.

**Blockers.** Gated on ≥ 2-week panel soak → earliest 2026-05-06. **Only pick this if CEO confirms they have been editing per-project settings via the new panel for ≥ 2 weeks without wanting to fall back.**

### Pick 4 — **Slice T01 — test-health cleanup** (medium, can run in parallel)

45 failures across 22 files — all drift per `test-suite-health.md`. Cleanup enables a CI gate that would have caught the 2026-04-22 smoke-race regression earlier. Category buckets:

- SOURCE_INSPECTION (50 % of failures) → rewrite as behavioural OR re-point to stable barrel paths
- COUNT (40 %) → swap exact `toHaveLength` for `toBeGreaterThan` with a floor comment
- TEXT_DRIFT (5 %) → update two string literals
- SCHEMA_DRIFT (5 %) → expand migration-038 evidence-table expected set

**Why pick 4.** Unblocks regression-catching CI for every slice after it. Genuine compounding value. No production risk.

**Blockers.** None. Can interleave with backend refactors.

### Pick 5 — **#001b residual + smoke-harness Smoke-preset alignment** (small)

Currently L5 default is "pause-until-authority-granted." Phase 2 ships the Smoke preset with `auto_run_qa_fixes: 'auto'` + `qa_block_mode: 'auto_fix'`. Without a per-project resolver consuming `qa_block_mode`, these values are inert. Slice ships:

- `qaBugRoutingService.routeQaRecommendation` consults `projects.qa_block_mode`
- `resolveQaRouting` fires `materialiseQaFixes` path when `qa_block_mode='auto_fix'`
- Smoke harness no longer needs any special-case authority handling — the preset drives behaviour

**Why pick 5.** Last resolver wiring gap from Phase 2's nullable columns. Completes the Phase-2 → Phase-3 story. Closes the #001b residual note in the L5 commit body.

**Blockers.** None, but benefit highest if Phase 3c / L9 lands first (so authority-first + notification hygiene are in place when auto-fix fires).

---

## 5. SLICE-INDEX.md — Phase E status column flips

Current doc says only slices 1 + 2 are DONE. Git log confirms the following also shipped pre-`system-audit`:

| Slice | Evidence |
|---|---|
| 4 credits forecast | `9cc9a07`, `f9dd8b0`, `09345a8`, `501b143`, `e717e7a`, `cad1772`, `9aced50` |
| 5 reviews + personas + prompt editor + cadence | `75f2a3f`, `f1890c4`, `72fd3d2`, `aa89f5c`, `582a64b` |
| 5.6 Proposals UI | `e684a25` + body (14-commit series per memory) |
| 6 Completion hook | `619dbdc`, `deded4b`, `5e87fcc`, `418bf40`, `0570f70` |
| 6.5 E2E smoke harness (Flavour B) | `98448c3`, `63e72ff`, `3afc7b2`, `4625a5f`, `cdd1c70`, `6fbf1d3` — harness itself then 6 post-ship fixes on same branch |

**Action for SLICE-INDEX.md:**
- Flip status column for slices 4, 5, 5.6, 6, 6.5 → **DONE**.
- Rewrite "Recommended order" list to start from the ACTUAL remaining queue (7 → 11 → 3 → 9 → 10) per memory `project_phase_e_state.md`.
- Slice 11 (Notifications & Receipts) still placeholder — call out that scope now includes closing #004 and should absorb Phase 3c if L9 doesn't land first.

---

## 6. Modularity-map.md — edits needed

- **Shipped rows** — all 12 verified. All SHAs resolve; all line-count deltas within ±20 %. No changes.
- **L7 + L8 + P2*** — already in the Shipped table.
- **M6 row** — flip priority indicator from `small` to `small — OVER CAP (737 lines)`.
- **M10 row** — update lines from 591 to 680; note growth.
- **F5 row** — annotate "drops off queue at P2e (file deletion)".
- **Approaching-cap watch list** — add `qaBugRoutingService.js` (633) and `gateService.js` (591).

---

## 7. Discarded / folded-in / stale

- **Old "Recommended order" in SLICE-INDEX** — stale; Phase 2 + audit branch have shifted priorities. New top-5 is §4 above.
- **Memory `project_phase_e_state.md` "recommended next order: 7 → 8 → 11 → 3 → 9 → 10"** — still accurate for Phase E proper, but `system-audit` branch work (L9, M6, P2e, T01, #001b) takes precedence before any Phase E slice resumes.
- **L7 / L8 / Phase 2 design / Phase 3a / Phase 3b** — all shipped. No longer candidates.
- **"Current stuck project `dd174fef-…c034`"** (referenced in 2026-04-22 + 2026-04-23 addenda) — not present in DB today. Either deleted already or id typo. Replaced by #018 (project `a9b2a847`) as the real stuck-state.
- **"Bundle #007 into Slice Ln"** — #007 already drive-by'd in L7 (`b673fbd`). No outstanding bundle.
- **"Phase 3 qa_block_mode resolver"** — folded into Pick 5 above (#001b residual).

---

## 8. Parking lot — observations, no slice yet

- **Codex CLI dispatch remains broken** (memory entry `project_codex_cli_broken.md`). Smoke engine flipped to openclaw + gpt-5.4. No fix until someone does a dedicated codex-path pass.
- **Double `GATE_APPROVED` audits from authority-granted auto-approve paths** — flagged benign in the smoke-race-fix addendum (orchestrator fires `directAdvance` from create-deliverable AND review-deliverable paths). Consider consolidating if CEO wants a clean audit_log. Currently structural-only noise.
- **`COMPLETION_REVIEW_OFFERED` expiry window** — coupled to `PROJECT_COMPLETED` audit and `intentParser`; stable today. Flag if any future "every_stage" tweak ever touches the launch→maintain fire.
- **DB pollution in `work_queue`** — 3 `scheduled` rows + 1 `failed` row with NULL `project_id`. Seeds + admin jobs (`dex-daily-digest-seed` etc.), not bugs. Noting for completeness.
- **`notification_preferences` table has 15 `event_type`-scoped rows with `channels_json={}`** — those are effectively inert (merge via `??` falls through to rule defaults) but still SHADOW the global catch-all row for their event_types. Pattern is accidental opt-out rather than designed. If #004 keeps the global row and just inverts semantics, these inert rows should also be cleaned up.
- **Event types NOT in the current `event_type`-scoped opt-out list** (eyeball sweep): `stage.standup`, `stage.report_posted`, `plan.chain_paused`, `task.failed`, `task.validation_passed`, `gate.advance_requested`, `deliverable.created`. Each still falls through to the global `{telegram:true}` today. Verify under #004 fix.
- **Potential future #024** — `projects.max_concurrent_agents`: if CEO ever actually wants a per-project concurrency cap, this is the clean slot. Today #017 closes by UI-surface deletion (P2e) since the column never existed.

---

## 9. Branch + service state snapshot

- Branch: `system-audit` (local only, never pushed).
- Tip commit: `12e797b` (`fix(vite): strictPort: true`).
- Last 5 code-bearing commits: `12e797b`, `d48be0b`, `e5f0c6a`, `96c2638`, `beb3200`, `96d863d`.
- Working tree: one `M server/services/dex/chainFailureService.js` (uncommitted local edit — unrelated to this session). One untracked smoke report under `docs/smoke-reports/`.
- Service `mission-control-dev.service`: `active`.
- `docs/audit/backlog-refresh-2026-04-23.md` (this file): new.

---

_Generated: 2026-04-23. Next audit recommended after the L9 bundle + M6 ship (or in ~2 weeks, whichever comes first)._
