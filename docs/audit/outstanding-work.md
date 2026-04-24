# Outstanding work — living tracker

**Last updated:** 2026-04-24 (M6 workQueueService split shipped · A3 flipped · L14 raw-SQL writer consolidation surfaced).
**Supersedes:** `backlog-refresh-2026-04-23.md` for ordering; open issues status still sourced from `open-issues.md`.

This is the single place to see "what's left to do" in plain English. Three sections:

1. **Active slice queue** — what to build, in order.
2. **Open issues** — bugs + gaps still live; where each one lands in the queue.
3. **Future slices (in memory)** — work saved for later; each has its own memory entry so future sessions can pick up without context loss.

Plus a short "discarded / absorbed" footnote so nothing looks like it got lost.

---

## 1. Active slice queue — in order

### Phase A — backend foundation (do NOW, parallel with design freeze)

Unaffected by UX direction. Unblocks everything else.

| # | Slice | Why | Size |
|---|---|---|---|
| ~~**A1**~~ | ~~**L9 bundle**~~ | ✅ Shipped 2026-04-24 — commits `2e8cee9` (#003), `5a19e92` (#004), `5572efd` (#019), and the final commit on this row (#020 + doc flips). Four correctness + noise fixes landed. | ~~small-medium~~ done |
| ~~**A2**~~ | ~~**L10 — orphan task materialisation**~~ | ✅ Shipped 2026-04-24 — `dex/replanService.js` lift + `heartbeat/reconcile.js::reconcileOrphanTasks` tick + autonomy-gated dispatch (manual notify / supervised propose-only with actor-scoped cooldown / autonomous full auto-materialise). 24-h resurface TTL + ORPHAN_RECONCILE_FAILED audit row on per-project catch. Two new `dex_settings` exposed on Heartbeat tab. Foundation for reactive work + templates + CEO manual adds + failed-task fixes is in place. | ~~medium~~ done |
| ~~**A3**~~ | ~~**M6 — workQueueService.js split**~~ | ✅ Shipped 2026-04-24 — commits `80f0834` (leaves) + `ed28ed7` (insert/mutate/state + barrel). 737 → 49-line barrel + 8 sub-modules under `workQueue/`. No public-API change. `#018` stuck project left for L10's reconciler (not bundled per revised plan). Follow-up L14 flagged: three raw-SQL writers (`planMaterialiser.js`, `planControlService.js`, `qaBugRoutingService.js`) still bypass the service. | ~~small~~ done |
| **A4** | **Slice 7 — `audit_ps`** | Dex tool that audits PS itself + files ps_improvement proposals into the meta-project. Makes future backlog audits a single tool call instead of a 2-hour manual pass. | medium |

**Parallel tracks (ship anytime in Phase A window):**

- **T01 — test-health cleanup.** 45 drift failures across 22 files. Enables a CI gate catching real regressions. Medium effort.
- **#001b — QA auto-fix resolver wiring.** Completes the Phase 2 → Phase 3 resolver story. Makes the Smoke preset's `qa_block_mode='auto_fix'` actually fire instead of pausing. Small.

### Phase B — frontend rearchitecture (starts after Phase A stabilises)

Building the new surfaces per `docs/dex/phase-3-ceo-chief/`.

| # | Slice | Ships | Depends on |
|---|---|---|---|
| **B1** | Dex HQ generalised shell | New component (distinct from ChatPage — ChatPage stays as the general-chat surface). Scope switcher left rail + chat main + canvas right + inline action chips + tool-based context. | A2 (L10) |
| **B2** | CEO Inbox | New surface. Pills: All / Proposals / Gates / Deliverables / Escalations / Paused / Undo Window. Click-through routing. Empty state. | B1 |
| **B3** | Project Detail redesign | Six visibility views (Overview with two lanes, Decision Stream, Engine Allocation, Deliverables & Reports, Proposals, Assets placeholder). Absorbs #008 polling gap (SSE). | B1 |
| **B4** | Global Dashboard | Cross-project grid. Summary row. Filter pills. Click-through to project detail or Dex HQ scope=project. | B3 (shares project-row component) |
| **B5** | Absorb Ideas Lab + ProjectChatPage + Project Review | Convert existing pages to redirect into Dex HQ scopes. Delete ProjectChatPage, IdeasLabPage, any Project Review page component. **ChatPage is NOT touched by this slice.** | B1 |
| **B6** | Four-tier action model + undo-window plumbing | `undo_queue` table + dispatcher integration. Per-tool `tier` metadata. Autonomy-mode tier shifts. Undo chip UI integrated with Inbox. | B2 |

### Phase C — capability upgrades

After foundation stable. Each is its own plan-mode cycle.

| # | Slice | Source (if new) | Size |
|---|---|---|---|
| **C1** | **L11 — Proposal quality upgrade** | Memory: `project_l11_proposal_quality_upgrade.md` | medium |
| **C2** | **L12 — Discover refinement** | Memory: `project_l12_discover_refinement.md` | medium-large |
| **C3** | **L13 — Asset generation domain** | Memory: `project_l13_asset_generation_domain.md` | large (own mini-phase) |
| **C4** | Slice 8 — Autonomous cadence monitor | Phase E carryover | small (needs B6 first) |
| **C5** | Slice 11 — Notifications & Receipts | Phase E carryover (re-scope first; may largely be absorbed by B2 + B6) | medium |

### Phase D — polish + remaining modularity

| # | Slice | Notes |
|---|---|---|
| D1 | P2e — delete StageSettingsDialog + ProjectDexSettings + `?legacy=1` | Gated on ≥ 2-week panel soak, earliest 2026-05-06. Closes #017 by deletion. Skip plan-mode. |
| D2 | Slice 3 — Dex Guide maintenance | Deliberately last so the Guide reflects finalised surfaces. |
| D3 | Slice 9 — UI parity remainder | What didn't get absorbed into B3. |
| D4 | Slice 10 — coding-standards validators | Self-contained automation; catches future cap violations. |
| D5 | M5 — projectService.js split | 878 lines |
| D6 | M7 — cliTaskRunner split | 753 lines |
| D7 | M8 — cliEngineService split | 656 lines |
| D8 | M9 — costService split | 646 lines |
| D9 | M10 — e2eSmokeService split | 680 lines (grown from 591) |
| D10 | F1 — ChatPage split | **Only if size-split still warranted.** ChatPage stays as general-chat surface; reconsider when Phase B settles. |
| D11 | F3 — GitOperationsDialog split | 864 lines |
| D12 | F6 — StageContent split | 850 lines |
| D13 | F7 — ScheduleDialog split | 711 lines |

---

## 2. Open issues — status

### Still open (verified 2026-04-23)

| Issue | Severity | One-line | Lands in |
|---|---|---|---|
| ~~**#003**~~ | ✅ | ~~`here.now` CLI shell-out fails silently~~ — L9 `2e8cee9` | resolved 2026-04-24 |
| ~~**#004**~~ | ✅ | ~~Global `notification_preferences` forces Telegram~~ — L9 `5a19e92` | resolved 2026-04-24 |
| **#008** | 🔵 | Project detail polling stops between tasks | **B3 (absorbed; likely SSE)** |
| **#016** | 🔵 | `parseIntent` has zero production callers — chat intent shortcuts die | **B1 (absorbed)** |
| **#017** | 🔵 | `max_concurrent_agents` UI input has no save path | **D1 (closed by P2e deletion)** |
| **#018** | 🟡 | Stuck smoke project `a9b2a847` — 4 work_queue rows NULL/NULL timing. **L10 (A2) adds the reconcile tick that now surfaces this class of orphan via the supervised propose-plan path.** M6 shipped without the A3 drive-by (scope reduced per revised plan 2026-04-24); the original 4 NULL/NULL rows remain and L10's reconcile tick is expected to surface them as supervised proposals. | **L10 (A2) shipped 2026-04-24**; await reconciler surfacing |
| ~~**#019**~~ | ✅ | ~~`PLAN_CHAIN_PAUSED` duplicates chat messages~~ — L9 `5572efd` | resolved 2026-04-24 |
| ~~**#020**~~ | ✅ | ~~Smoke harness hardcodes `supervised`~~ — L9 final commit | resolved 2026-04-24 |
| **#021** | ⚪ | `draftPlanBuilder.js:283` reads `task.role_override` — column doesn't exist | cosmetic; bundle when touching planBuilder |
| **#022** | 🔵 | `gatherStats` tier distribution empty (`decision_json.chosen.tier=null`) | small follow-up to Phase 3a |
| **#023** | ⚪ | Watch-list: `qaBugRoutingService.js` (633), `gateService.js` (591) near cap | modularity-map update only |
| **#I01** | investigation | Dex HQ project-chat vs Notifications tab scoping | **ABSORBED** into Phase 3 design (conversation surfaces replace the dual-path question) |

### Stale status — doc flips only (code is fixed)

| Issue | What's wrong | Action |
|---|---|---|
| **#014** | `open-issues.md` says "Status: open" | L5a `bac81da` closed it. Flip to ✅ resolved 2026-04-21. **A1 handles this.** |
| **#015** | Same pattern — `force_manual` strict | L5a `bac81da` closed it. Flip to ✅ resolved 2026-04-21. **A1 handles this.** |

### Previously resolved (already correctly marked ✅ in open-issues.md)

Keeping a brief list for audit — these don't need action. Keep rows for 30 days then delete per doc rules.

- #001 (L3 QA ship/pause wiring)
- #001b (L5 QA block flow + #011 dispatcher)
- #002 (L1 work_queue retry drift)
- #006 (L2 standup enum)
- #007 (L7 drive-by date formatting)
- #009 (L7 reports surfaced on project detail)
- #010 (L6 plan display pin fidelity)
- #011 (L5 dispatcher wiring)
- #012 (Phase 3a reports_mode)
- #013 (L8 deliverChat status)

---

## 3. Future slices saved in memory

Four memory entries capture future work so it persists across sessions. Each has a full spec.

| Memory file | Slice | When to schedule |
|---|---|---|
| `project_l11_proposal_quality_upgrade.md` | **L11** — Proposal template schema + specialist fan-out + rich canvas render in scope=proposal | Phase C, after B1 / B2 ships so scope=proposal view exists |
| `project_l12_discover_refinement.md` | **L12** — Discover sourcing + synthesis + budget + cadence + playbook system | Phase C, after or paired with L11 |
| `project_l13_asset_generation_domain.md` | **L13** — Logo / banner / sprite / (future) video generation; new specialist; gallery view; conversational revision | Phase C. Own design session before implementation. |
| `project_ceo_chief_model.md` | **Phase 3 design reference** — full conversation-model architecture | Read before starting any Phase B slice |

Location: `~/.claude/projects/-home-paul/memory/` — global memory; readable from any session.

Also in memory for operational / guidance context:

| Memory file | Purpose |
|---|---|
| `project_phase_e_state.md` | Phase E slice history (background context) |
| `project_system_audit_branch.md` | System-audit branch operational history |
| `project_codex_cli_broken.md` | Codex CLI dispatch broken (OQ#4) — lower priority deferral |
| `reference_backlog_audit_kickoff.md` | How to re-run a backlog audit when stale |
| `feedback_*.md` × several | CEO behaviour / collaboration preferences |

---

## 4. Open questions still pending CEO input

These weren't locked during the Phase 3 design session. Flagged for future decisions:

- **OQ#4 Codex CLI broken.** Lower priority deferral. Only matters if you want codex as a real engine. Staying on openclaw + gpt-5.4 works today.
- **Undo window default lengths.** Initial defaults in `04-tiered-actions.md` are recommendations (5 / 10 / 15 / 30 min by action class). CEO may want to tune during B6.
- **Revert coverage.** B6 needs a declared revert implementation for every Tier 2 action. If revert doesn't exist for a desirable action, either (a) write revert, or (b) keep the action at Tier 3. TBD per action as B6 lands.
- **Cross-project proposal aggregation.** Today's design: cross-project proposals show up in the CEO Inbox with a project badge. No global Proposals page. If browsing-across-projects becomes common behaviour, consider adding a `/proposals` filter view on the Global Dashboard.
- **Template system for auto-tasks.** README + wireframe are hardcoded auto-creates today. A template system (database-backed, per-project configurable) is a likely Phase C or D slice but wasn't scheduled. If CEO wants this sooner, it's a natural follow-on to L10 + B3.

---

## 5. Absorbed / discarded — so nothing looks missing

For clarity: the 2026-04-23 backlog refresh had 26 items. Where did each land?

| Original item | Landing |
|---|---|
| L9 bundle | A1 ✓ |
| L10 orphan materialisation | A2 ✓ |
| M6 workQueueService split | A3 ✓ |
| Slice 7 audit_ps | A4 ✓ |
| T01 test-health | Phase A parallel track ✓ |
| #001b QA auto-fix | Phase A parallel track ✓ |
| #008 polling gap | ABSORBED into B3 |
| #016 chat intent-consumer | ABSORBED into B1 |
| #017 max_concurrent_agents | Closed by D1 (P2e deletion) |
| #I01 chat scoping investigation | ABSORBED into Phase 3 surface design |
| OQ#2 + OQ#3 stage coupling | ABSORBED into Phase 3 reactive-lane design |
| OQ#4 Codex CLI | Lower priority defer |
| P2e StageSettingsDialog | D1 (gated on soak) |
| Slice 3 Dex Guide | D2 |
| Slice 8 autonomous cadence | C4 |
| Slice 9 UI parity | D3 or absorbed by B3 |
| Slice 10 validators | D4 |
| Slice 11 Notifications & Receipts | C5 (re-scope first) |
| M5 / M7-M10 backend splits | D5-D9 |
| F1 ChatPage split | D10 (ChatPage KEPT — only split if still warranted) |
| F2 ProjectChatPage split | ABSORBED into B5 (DELETED there) |
| F3 GitOperationsDialog split | D11 |
| F4 IdeasLabPage split | ABSORBED into B1 (scope=idea) |
| F6 StageContent split | D12 |
| F7 ScheduleDialog split | D13 |
| Stuck smoke project `a9b2a847` | A3 drive-by |

Added during design session (not in the original 26):

| New item | Status |
|---|---|
| L11 Proposal quality upgrade | C1 · memory entry |
| L12 Discover refinement | C2 · memory entry |
| L13 Asset generation domain | C3 · memory entry |
| Meta-project treatment | Locked in Phase 3 design (00-index decision 19) |
| Decision Stream view | Locked (06-visibility-views) |
| Engine Allocation view | Locked (06-visibility-views) |
| Four-tier action model | Locked (04-tiered-actions) |
| Undo-window mechanism | Locked + new slice B6 |
| Two-lane project model | Locked (05-lifecycle-and-lanes) |

Nothing got lost.

---

## How to use this doc

- **Before picking a slice:** read this first, then open the matching kickoff under `docs/dex/startup-docs/` (see map below), then read `docs/dex/phase-3-ceo-chief/00-index.md` for the Phase B/C/D context.
- **When closing an issue:** update `open-issues.md` status AND cross off the row here. Keep this doc current — it's the single-page index.
- **When adding a new slice:** add it to Phase A/B/C/D section, and save the full scoping to memory if it's substantive.
- **When the queue gets stale:** re-run `BACKLOG-AUDIT-KICKOFF` in a fresh session. That produces a dated refresh doc, which becomes the source for updating this file.

## Kickoff docs — copy-paste session starters

One per slice · numbered in order · do them in order. Folder: `docs/dex/startup-docs/`.

### Steps 1-6 · Backend foundation (before UI rebuild)

| Step | File | Plain-English purpose | Internal tag | Status |
|---|---|---|---|---|
| 1 | `1-noise-cleanup-KICKOFF.md` | Publish tool + notification fixes + smoke hygiene | L9 | ✅ shipped 2026-04-24 |
| 2 | `2-orphan-task-foundation-KICKOFF.md` | Auto-schedule tasks the scheduler can't see (foundation for UI rebuild) | L10 | ✅ shipped 2026-04-24 |
| 3 | `3-workqueue-split-KICKOFF.md` | Refactor over-cap work-queue service file | M6 | ✅ shipped 2026-04-24 |
| 4 | `4-qa-auto-fix-wiring-KICKOFF.md` | Make the QA "auto-fix" setting actually work | #001b | pending |
| 5 | `5-ps-self-audit-KICKOFF.md` | Let Dex audit Project Studio itself | Phase E Slice 7 | pending |
| 6 | `6-test-suite-cleanup-KICKOFF.md` | Fix 45 stale test failures | T01 | pending (parallel-track) |

**Step 6 can run in parallel with any of 2-5** — independent track, tests-only.

### Steps 7-12 · UI rebuild (Phase 3 CEO↔Chief model)

Only start AFTER step 2 has shipped (the UI rebuild depends on orphan-task materialisation).

| Step | File | Plain-English purpose | Internal tag | Status |
|---|---|---|---|---|
| 7 | `7-dex-hq-rebuild-KICKOFF.md` | New Dex HQ with scope switcher + canvas | Phase 3 · B1 | pending |
| 8 | `8-ceo-inbox-KICKOFF.md` | Unified decision queue with pills | Phase 3 · B2 | pending |
| 9 | `9-project-detail-redesign-KICKOFF.md` | Six visibility views + two-lane project work | Phase 3 · B3 | pending |
| 10 | `10-global-dashboard-KICKOFF.md` | All-projects-at-a-glance grid | Phase 3 · B4 | pending |
| 11 | `11-absorb-old-chat-pages-KICKOFF.md` | Delete ProjectChatPage + IdeasLabPage + Project Review (ChatPage stays) | Phase 3 · B5 | pending |
| 12 | `12-action-tiers-undo-window-KICKOFF.md` | Four-tier action model + undo-window | Phase 3 · B6 | pending |

### After step 12

Phase 3 UI rebuild complete. Next queue:
- **Phase C · capability upgrades** — L11 proposal quality · L12 Discover refinement · L13 asset generation domain · Slice 8 autonomous cadence · Slice 11 Notifications rework. Kickoffs to be created when you get to them.
- **Phase D · polish + remaining modularity** — P2e deletion · remaining M5/M7-M10 backend splits · Slice 3 Dex Guide · small frontend splits.

### Sibling kickoffs already in the folder

- `P2D-KICKOFF.md` — reference example of the format (P2d ProjectsTab rewrite, shipped)
- `SESSION-KICKOFF.md` — the original P2a template (historical)
- `BACKLOG-AUDIT-KICKOFF.md` — re-run the backlog audit session when the living tracker feels stale

_Living tracker. Updated as slices ship + new work surfaces._
