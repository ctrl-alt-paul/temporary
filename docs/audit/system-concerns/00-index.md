# System-Concerns Audit — 2026-04-20

**Auditor:** CEO (Paul) + Claude Code assistant
**Branch:** `system-audit`
**Context:** Phase E shipped a lot of features. The smoke harness (slice 6.5) exposed that load-bearing concerns are implemented in multiple places, with drift and duplication causing silent correctness bugs. This audit maps every major concern to its current home, identifies duplications, and recommends consolidations. Output drives the next wave of slices.

**This audit replaces my earlier offer to build a "Pipeline Atlas" with the CEO's redirection: fix the code, let it be the map.**

---

## How to read this

Each concern is one deep-dive document. The deep dive answers four questions:

1. **What does this concern do, in plain English?** (CEO-readable.)
2. **Where does it live today?** (file:line references for every claim — agents use these.)
3. **What's duplicated / contradictory / broken?**
4. **The consolidation — the single source of truth we should have.**

Every deep dive ends with a **proposed slice** — a named, scoped piece of work that does the consolidation. The intent is that the audit directly produces the next ~6-10 slices.

---

## The 15 concerns

### Execution layer — how tasks run

| # | Concern | Priority | One-line symptom |
|---|---|---|---|
| 01 | [Task dispatch](./01-dispatch.md) | 🔴 critical | Two dispatch paths (`pipelineExecutor` vs `scheduler+taskRunnerService`) with divergent behaviour — QA routing lives in one, not the other. |
| 02 | [Gate advance](./02-gate-advance.md) | 🟡 medium | Three paths: `request+approve`, `directAdvance`, `sendBack`. Partially consolidated via `afterStageAdvance` (2026-04-20). Still inconsistent. |
| 03 | [Deliverable review](./03-deliverable-review.md) | 🟡 medium | Auto-approve by orchestrator, `review_deliverable` tool, and explicit CEO approval overlap with no clear rules per autonomy mode. |
| 04 | [QA routing](./04-qa-routing.md) | 🔴 critical | `processQaCompletion` only called from `pipelineExecutor` — scheduler-dispatched QA tasks ship broken builds. THE load-bearing bug from slice 6.5 smoke. |
| 05 | [Retry logic](./05-retry-logic.md) | 🔴 critical | `work_queue.status` never flips `failed → completed` on a successful retry. Predecessor check reads stale wq status instead of `tasks.status`. Blocks downstream tasks. Plus `here.now` CLI dependency causes silent retries on every publish. |
| 06 | [Scheduler gating](./06-scheduler-gating.md) | 🟡 medium | `checkPlanGate` over-defers on stale signals. `reschedule_buffer_min` + `max_reschedule_attempts` silent-pause happens with no CEO notification. |
| 07 | [Chat + notifications](./07-chat-notifications.md) | 🟡 medium | `heartbeatService.emitHeartbeatNote` (raw audit string → chat) and `notificationDispatcher` (templated → app/telegram) are independent. Duplicate chat messages. Events with "chat-only" defaults still telegram because of a global pref override. Standup shows `Shipped: 0 tasks` (status filter bug). |

### Decision layer — how Dex decides

| # | Concern | Priority | One-line symptom |
|---|---|---|---|
| 08 | [Tier resolution](./08-tier-resolution.md) | 🟡 medium | Task pin (`tasks.engine_override`) read at dispatch (correct) but not at `propose_plan` time if task created mid-flight. Chat `pin_engine` intent parsed but not wired to plan ctx. Plan display lies to CEO. |
| 09 | [Gate systems](./09-gate-systems.md) | 🟡 medium | Four overlapping gate systems: authority cascade, danger zone, budget gate, quality-floor veto. Composition rules undocumented; interactions surprise at runtime. |
| 10 | [Brief → Maintain lifecycle](./10-lifecycle.md) | 🔵 low | Audit event ordering inconsistent per stage. Some events fire from the service that caused them, others from orchestrator, others from heartbeat. No single "pipeline state machine" definition. |

### CEO-facing layer — how Paul drives Dex

| # | Concern | Priority | One-line symptom |
|---|---|---|---|
| 11 | [CEO ↔ Dex chat](./11-ceo-dex-chat.md) | 🔴 critical | Dex Guide shows 25+ prompt examples. Each should resolve to a tool invocation. Unknown how many actually work end-to-end today. Missing tools, broken intent mappings, silent fallbacks — all likely. |
| 12 | [Scheduling end-to-end](./12-scheduling.md) | 🟡 medium | Scheduling surface: `plan_project_schedule`, `reschedule_plan`, `cancel_plan`, `work_queue.scheduled_at`, calendar integration, `dex_monitors` for cadences, `reschedule_buffer_min`. Coherent story? Unknown. |
| 13 | [Proposals lifecycle](./13-proposals.md) | 🟡 medium | `create_proposal`, `validate_proposal`, `approve_proposal`, `shelve_proposal`, `merge_proposals`, `split_proposal`, `attach_evidence`, `followup_research`. Who fires which, when, in which mode? Auto-approval rules, project routing, session context injection. |
| 14 | [Maintain-stage continuous](./14-maintain-mode.md) | 🟡 medium | What happens when a project sits at `maintain` under `continuous` autonomy? Feature proposals? Code review cadences? Unknown whether this is wired vs aspirational. |
| 15 | [Autonomy modes — behavioural](./15-autonomy-modes.md) | 🔴 critical | `manual` / `supervised` / `autonomous` / `continuous`. Per decision point (deliverable approval, gate advance, task failure, cost drift, QA recommendation), does each mode behave as advertised? Evidence-based side-by-side table. |

---

## Priority summary

**🔴 5 critical concerns** — already causing observable bugs in real smoke runs:

- **#04 QA routing:** Projects ship broken builds silently. Load-bearing correctness bug.
- **#05 Retry logic:** One failed attempt permanently blocks downstream tasks even when the retry succeeds.
- **#11 CEO↔Dex chat:** The primary CEO interface. If the Dex Guide examples don't work, the whole product is broken.
- **#15 Autonomy modes:** If mode behaviour doesn't match the promise, every autonomous/supervised project is running on wrong assumptions.
- **#01 Task dispatch:** Underlies #04 — two paths, divergent behaviour, root cause of several bugs.

**🟡 8 medium** — not actively firing but architecturally brittle.

**🔵 2 low** — would improve clarity but no known blast radius.

---

## Cross-cutting observations

While mapping the 15 concerns, three patterns emerged that drive most of the duplication:

### Observation A — "Two parallel pipelines"
Both `pipelineExecutor` and the `scheduler + taskRunnerService` combo run tasks end-to-end. They diverge in: QA routing (#04), deliverable auto-approve rules (#03), retry behaviour (#05), telemetry (#07). This is the single biggest source of correctness bugs in this audit. **Consolidation: one pipeline, not two.** The scheduler dispatches; `pipelineExecutor` is deprecated; `taskRunnerService` becomes the only execution entry point.

### Observation B — "Parallel notification paths"
`heartbeatService.emitHeartbeatNote` posts raw audit messages to the project Dex session (chat only, no templating). `notificationDispatcher` uses `NOTIFICATION_RULES` + templates + channel routing (app/telegram/chat). Both fire independently; neither knows about the other. **Consolidation: one event projection layer.** Every audit event flows through the dispatcher; the dispatcher writes to chat as one of its channels, with templates, with dedup.

### Observation C — "Tools overlap with services"
Several operations exist BOTH as a toolbelt tool (Dex-callable, ledgered, danger-zone-gated) AND as a direct service call (bypasses gates). Examples: `gateService.directAdvance` has no tool wrapper; `orchestratorService.createDeliverable` runs outside the toolbelt; `here.now` publish is a CLI shell-out, not a tool. **Consolidation: every mutation is a tool.** Services become the tool's dispatch implementation, not a parallel API.

---

## The consolidation plan

After writing each deep dive I'll list the proposed slices. The expected shape, roughly:

| Slice | Consolidates | Est. impact |
|---|---|---|
| **A** | #01 + #04 — pipeline paths + QA routing | Kills the biggest correctness bug. Likely touches 4-6 files. |
| **B** | #05 — retry logic + work_queue status coherence + here.now → tool | Unblocks every stuck plan. Touches scheduler + work_queue repo + new toolbelt tool. |
| **C** | #07 — notification paths | One event projection layer. Kills duplicate chat messages + telegram noise. |
| **D** | #11 + #15 — CEO↔Dex chat integrity + autonomy-mode behavioural compliance | Every Dex Guide example works end-to-end; mode labels match behaviour. |
| **E** | #08 — tier resolution + plan display fidelity | Plan shows pinned engines; chat pin_engine intent flows through. |
| **F** | #03 — deliverable review (absorbs surviving bits of #02 gate advance) | Clean rules per autonomy mode. |
| **G** | #09 — gate systems composition | Document the four gates' order-of-operations; fix surprises. |
| **H** | #12 + #13 + #14 — scheduling end-to-end, proposals, maintain-mode | Round out CEO-driven flows. |
| **I** | #06 + #10 — scheduler gating cleanup + lifecycle event ordering | Nice-to-haves. |

Nine slices. Estimated 3-4 weeks of focused work to land A through F (the critical ones). G-I are longer-tail.

---

## Navigation

Start with the deep dives in priority order:

1. **[#04 QA routing](./04-qa-routing.md)** — the smoke bug that triggered this whole audit.
2. **[#01 Task dispatch](./01-dispatch.md)** — why #04 exists; the architectural root cause.
3. **[#02 Gate advance](./02-gate-advance.md)** — partially fixed, where it stands now.
4. ... then the rest in numeric order.

---

## Ground rules for this audit

- **Every claim is file:line referenced.** If I don't have a file reference, I say "unknown — needs deep dive."
- **No architectural speculation without evidence.** Recommendations back into what the code would need to change.
- **CEO-readable.** A non-programmer should be able to follow the symptom and the consolidation direction. Code references are there for agents.
- **Short.** Each deep dive targets ≤200 lines. If it wants to be bigger, I split it.

_Last updated: 2026-04-20._
