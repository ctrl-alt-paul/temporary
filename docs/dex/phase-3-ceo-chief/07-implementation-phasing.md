# 07 — Implementation phasing + backlog triage

## Phase split

### Phase 0 — Design (NOW)

**Output.** This doc set + wireframe + memory entry. Zero production code.

**Done signal.** CEO approves wireframe + mental model. Phase A starts in parallel.

### Phase A — Backend foundation (parallel with Phase 0, runs NOW too)

Unblocks noise + enables the architecture. Unaffected by UX direction.

| Slice | Purpose | Size |
|---|---|---|
| ~~**L9**~~ | ✅ Shipped 2026-04-24 (4 commits `2e8cee9`, `5a19e92`, `5572efd`, final). Notification + publish + smoke hygiene. Closed #003, #004, #019, #020. | ~~small-medium~~ done |
| **L10** | Orphan task materialisation — heartbeat reconcile scans for orphan tasks; autonomy mode drives behaviour; Tier 2 with undo-window for autonomous mode. **Foundation for everything reactive.** | medium |
| **M6** | workQueueService split — now over 700-line cap. Mandatory. | small |
| **Slice 7 audit_ps** | PS self-audit tool — enables meta-project proposals. Accelerates future audits. | medium |

**Parallel tracks:**
- T01 test-health cleanup (enables CI gates on regressions).
- #001b QA auto-fix resolver wiring (completes Phase 2 / Phase 3 resolver story).

### Phase B — Frontend rearchitecture (starts after Phase A stabilises)

Six plan-mode slices to build the new surfaces. Each is its own plan-mode cycle with CEO approval.

| Slice | Ships | Depends on |
|---|---|---|
| **B1** — Generalised Dex HQ shell | Scope switcher left rail + chat main column + canvas right column. Same-page scope transitions with new threads per scope. Inline action chips. Context-via-tools (not upfront dump). | L10 |
| **B2** — CEO Inbox | New surface. Pills: All / Proposals / Gates / Deliverables / Escalations / Paused / Undo Window. Row-click behaviour. Empty state. | B1 (for scope routing on click) |
| **B3** — Project Detail redesign | Six visibility views (Overview / Decision Stream / Engine Allocation / Deliverables & Reports / Proposals / Assets placeholder). Header with gear + chat button + autonomy badge. | B1 |
| **B4** — Global Dashboard | Cross-project grid. Summary row. Filtering. Click-through routing. | B3 (shares project-row component) |
| **B5** — Absorb Ideas Lab + Project Chat + Project Review | Convert existing pages to redirect into Dex HQ scopes. Delete old page components. Migrate data from `dex_messages` vs `project_chat_messages` if needed. | B1 |
| **B6** — Four-tier action model + undo-window | New `undo_queue` table + dispatcher integration. Per-tool tier metadata. Autonomy-mode tier shifts. Undo chip UI in Inbox. | B2 (Inbox shows undo items) |

**Rough effort.** Phase B total ~3-5 weeks if slices execute linearly; less with careful parallelisation (B1 + B3 can land before B2 without blocking, since B2 needs the scope-routing behaviour from B1).

### Phase C — Capability upgrades

After the foundation is stable. Each is its own plan-mode cycle.

| Slice | Ships |
|---|---|
| **L11** | Proposal quality upgrade — schema + specialist fan-out + template rendering in scope=proposal canvas |
| **L12** | Discover refinement — sourcing + synthesis + budget + cadence + playbooks |
| **L13** | Asset generation domain — new specialist (Pixel or extend Nova) + task types + gallery view on project detail + conversational revision |
| **Slice 8** | Autonomous cadence monitor — depends on Slice 7 + continuous-mode spec from B6 |
| **Slice 11** | Notifications & Receipts — 13-section scope; may absorb residual #004 work |

### Phase D — Catch-up + polish

Everything the old backlog had that survives.

| Slice | Ships |
|---|---|
| **P2e** | Delete StageSettingsDialog + ProjectDexSettings — closes #017 by surface deletion. Still gated on panel soak window (earliest 2026-05-06). Skip plan-mode. |
| **Slice 3** | Dex Guide maintenance — updated to reflect the new surface architecture. Deliberately last. |
| **Slice 9** | UI parity catch-up — anything from old Phase E that didn't survive B3. |
| **Slice 10** | Coding-standards validators — automated cap checks etc. Self-contained. |
| **M5** | projectService.js split |
| **M7** | cliTaskRunner split |
| **M8** | cliEngineService split |
| **M9** | costService split |
| **M10** | e2eSmokeService split |

### What's deferred / never

- **F1 ChatPage split** — NOT superseded. ChatPage stays as the general-chat surface (not Dex HQ). Size-split remains a Phase D decision.
- **F2 ProjectChatPage split** — DELETED in B5 (absorbed into Dex HQ scope=project).
- **F3 / F4 / F6 / F7** — smaller frontend splits; Phase D if still relevant post-implementation.
- **#008 polling gap** — resolved naturally if B3 uses SSE for project detail page state. Drop from backlog if so.
- **#016 chat intent-consumer** — becomes first-class in B1's scope-aware tool routing. Drop as standalone slice.
- **Slice 11 (Notifications & Receipts old form)** — may be largely absorbed by Phase B's Inbox + Decision Stream work. Re-scope before planning.

## Backlog triage — the 26-item list

From the 2026-04-23 backlog refresh:

| Original item | New status |
|---|---|
| L9 bundle | **Phase A** — ship now |
| L10 orphan materialisation | **Phase A** — ship now (NEW naming; wasn't in the 26 list) |
| OQ#2 + OQ#3 stage-coupling design | **ABSORBED** into Phase 0 (reactive lane is the answer) |
| M6 workQueueService split | **Phase A** — ship now |
| Slice 7 audit_ps | **Phase A** — ship now |
| P2e delete StageSettingsDialog | **Phase D** — gated on soak |
| #001b QA auto-fix residual | **Phase A parallel track** |
| #008 polling gap | **Absorbed in B3** (SSE likely) |
| T01 test-health | **Phase A parallel track** |
| OQ#4 Codex CLI | **Still open; lower priority; defer until someone needs codex** |
| Slice 8 autonomous cadence | **Phase C** — needs B6 first |
| Slice 11 Notifications & Receipts | **Re-scope; absorb into B2 + B6 if possible; otherwise Phase C** |
| #016 chat intent-consumer | **ABSORBED** into B1 |
| M5 projectService split | **Phase D** |
| M7 cliTaskRunner split | **Phase D** |
| M8 cliEngineService split | **Phase D** |
| M9 costService split | **Phase D** |
| M10 e2eSmokeService split | **Phase D** |
| Slice 9 UI parity | **Absorb into B3** or **Phase D** |
| Slice 10 validators | **Phase D** |
| F1 ChatPage split | **KEEP — ChatPage serves general chat, not Dex HQ orchestration. If size-split still warranted, Phase D.** |
| F2 ProjectChatPage split | **DELETE — replaced by B5** |
| F3 GitOperationsDialog split | **Phase D (low priority)** |
| F4 IdeasLabPage split | **DELETE — absorbed by B1 scope=idea** |
| F6 StageContent split | **Phase D** |
| F7 ScheduleDialog split | **Phase D** |
| Slice 3 Dex Guide | **Phase D** |

## Ordering — what to do first

**Weeks 1-2 (NOW):**

1. ~~Ship **L9 bundle**~~ ✅ shipped 2026-04-24.
2. Ship **L10 orphan materialisation** (foundation for everything reactive) — kickoff at `docs/dex/startup-docs/2-orphan-task-foundation-KICKOFF.md`.
3. Ship **M6 split** (cap violation, fast) — kickoff at `3-workqueue-split-KICKOFF.md`.
4. In parallel: **Slice 7 audit_ps** (`5-ps-self-audit-KICKOFF.md`), **T01 test-health** (`6-test-suite-cleanup-KICKOFF.md`), **#001b** (`4-qa-auto-fix-wiring-KICKOFF.md`).
5. Design work: close any design questions that emerge during Phase A implementation.

**Weeks 3-5:**

6. **Phase B** slices in order: B1 → B3 in parallel with B2 → B4 → B5 → B6.

**Weeks 6-8:**

7. **Phase C** — L11 → L12 → L13 (asset domain is a mini-phase on its own). Slice 8 after B6.

**Weeks 9+:**

8. **Phase D** — polish, remaining modularity splits, dormant frontend splits, Dex Guide refresh.

## Acceptance tests per phase

**Phase A done when:**
- No smoke run produces orphan tasks.
- Credits no longer force-pushed to Telegram for muted events.
- `workQueueService.js < 400 lines`.
- `audit_ps` produces at least one coherent PS proposal.

**Phase B done when:**
- No session uses ProjectChatPage, ProjectReview, or IdeasLabPage directly. (ChatPage stays for general chat — unrelated to Phase 3.)
- CEO Inbox is the single decision queue.
- Dex HQ scope switching works end-to-end with canvas + tools.
- Undo window functions for at least 5 Tier 2 actions.

**Phase C done when:**
- New proposals fill the L11 template fully (research + implementation + alternatives + risks).
- Discover scan produces actionable proposals under budget.
- CEO can generate + approve + attach assets in a project workflow.

**Phase D done when:**
- All backend files under 700-line cap.
- Dex Guide reflects current architecture.
- T01 drift cleared; CI gate on regressions possible.

## Risk flags

- **Data migration** — `dex_messages` vs `project_chat_messages` tables need unification for B5. May be messier than expected.
- **Existing ledger audit dependency** — `PROJECT_COMPLETED` / `STAGE_REPORT_POSTED` audit keys are consumed by multiple subsystems. Phase B must not accidentally regress these.
- **Authority + danger-zone overlay complexity** — the tier system composes with authority rules. Getting this wrong in B6 could break existing autonomy behaviour.
- **Canvas schema versioning** — canvas schemas per scope will evolve. Need a versioning scheme so old ideas/proposals don't break on schema updates.

## What NOT to do

- Don't build Phase B UI on top of the old surfaces' code. Start fresh components that derive from this design; let old pages redirect / delete at B5.
- Don't absorb more backlog items into Phase B than already called out. Scope creep here destroys velocity.
- Don't let "one more small surface" happen. Four top-level surfaces is the deal.
- Don't ship Phase B without Phase A done. L10 is foundational; Phase B will regress without it.
