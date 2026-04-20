# Concern #02 — Gate advance

**Priority:** 🟡 medium. Partially consolidated in this session (`afterStageAdvance` helper shipped 2026-04-20). Still has inconsistencies in which path gets used when.

## What this does, in plain English

A "gate" is the transition between two stages: spec → design, design → build, build → test, test → launch, launch → maintain, maintain → grow. Advancing a gate means the stage is considered done and the project moves forward. Advancing is consequential — it merges the stage branch into main, tags a release, fires stage-completion reports, starts the next stage's tasks. Three different code paths do it. They've slowly diverged.

## The three paths

### Path A — `requestAdvancement` + `approveAdvancement` (the "CEO approves" pattern)

`server/services/gateService.js:242` — `requestAdvancement(projectId, options)`: logs `GATE_ADVANCE_REQUESTED` with `pending=true` + a `gateId`. No state change yet.

`server/services/gateService.js:276` — `approveAdvancement(projectId, notes)`: finds the pending request, merges the branch (`mergeAndAdvanceStage`), flips `project.stage`, logs `GATE_APPROVED`, calls the post-advance helper.

**Callers:**
- `POST /api/gates/:id/approve` HTTP route (`server/routes/gates.js:29`).
- `approve_gate` toolbelt tool (`server/services/dex/toolRegistry/gate.js:46`).
- `request_gate_advance` tool → creates the pending request; someone else has to approve.

**Intent:** this is what fires when the CEO explicitly approves a gate in Dex HQ chat via the approve_gate tool, or taps Approve in the inline gate-advance buttons. Supervised mode + `approve_gate` authority pending → this path.

### Path B — `directAdvance` (the "just advance" pattern)

`server/services/gateService.js:516` — `directAdvance(projectId, notes)`: validates the transition, merges the branch, flips `project.stage`, logs `GATE_APPROVED` with `direct:true`, calls the post-advance helper.

**Callers (5 of them):**
- `POST /api/gates/:id/direct-advance` HTTP route (`server/routes/gates.js:47`).
- `pipelineExecutor.js:321` — after QA ships.
- `orchestratorService.js:453` — after every task-completion when all stage tasks done + authority allows.
- `orchestratorService.js:686` — after every deliverable approval when all stage tasks done + authority allows.
- `StageContent.tsx:118` — the project detail page's "Advance" button.
- `e2eSmokeService.js:272` — the smoke harness.

**Intent:** "skip the request/approve dance, just go." Used by every auto-advance path and most manual CEO clicks.

### Path C — `sendBackStage` (the "roll back" pattern)

`server/services/gateService.js` (around the rejectAdvancement/sendBack area) — flips `project.stage` backward, resets tasks in the later stage.

**Callers:**
- `send_back_stage` tool.
- `rejectAdvancement` when a pending request is rejected with a `send_back` resolution.
- QA bug routing (`qaBugRoutingService.js`) when Fix Required — *intended*, but concern #04 shows this doesn't fire in the scheduler path.

## Recent fix — `afterStageAdvance`

Committed 2026-04-20 (commit `4625a5f`). Both `approveAdvancement` and `directAdvance` now call a shared `afterStageAdvance({ projectId, fromStage, toStage })` helper (`gateService.js:85-135`). The helper:

1. Creates the README task at `test → launch` (idempotent).
2. Posts a stage standup (idempotent via `hasStandupBeenPosted`).
3. Fires the completion report at `launch → maintain` (idempotent via `hasReportBeenPosted`).

Before this fix, the completion hook only fired from `approveAdvancement` — meaning every auto-advance, smoke run, and UI "Advance" click lost the `PROJECT_COMPLETED` audit + completion report. Now fixed for any path.

**What still isn't consolidated:**

- `sendBackStage` has its own merge/cleanup logic, not routed through the helper. Rollback-specific hooks are scattered.
- The post-advance hook is called; the pre-advance validation is not. `directAdvance` calls `validateAdvancement`; `approveAdvancement` trusts the existing pending request. Different validation posture.
- `sendBack` and `reject` semantics overlap but aren't the same — need a clearer distinction.

## Duplications / contradictions / gaps

1. **Five callers of `directAdvance` versus one of `approveAdvancement`.** The "directly advance" pattern dominates. The `request/approve` flow is used only when someone explicitly wants the two-step dance. Most CEO approvals in chat probably go through `approve_gate` → `approveAdvancement`, so both patterns are live — but the user mental model of "approving a gate" and "directly advancing" is the same; only the ledger semantics differ.
2. **No tool wraps `directAdvance`.** It's called via HTTP route directly (smoke harness) or via service import (orchestrator, pipeline, UI). This bypasses the ledger + danger-zone gate. Every mutation should be a tool (cross-cutting observation C).
3. **`orchestratorService` decides to auto-advance based on partial signals.** Lines 446-464 and 678-696 check `allStageTasksDone + authorityService.resolve('approve_gate', ...)` — a different gate check than the validation inside `directAdvance`. Two gate evaluations on different criteria.
4. **`sendBack` is an outlier.** Rollback logic lives in its own path with its own helpers. The "post-send-back" hooks (reset tasks, re-dispatch QA, notify CEO) aren't shared with the advance hooks.

## Consolidation

**Proposed end-state:**

- **One gate-transition primitive.** Internal function `transitionStage({ projectId, fromStage, toStage, direction: 'advance'|'send_back', actor, reason })` with a single implementation: validation → branch merge or rollback → stage flip → audit → `afterStageTransition` hook (extended helper).
- **Three tools wrap it:**
  - `advance_gate` — one-step advance (replaces both the raw `directAdvance` HTTP endpoint and the current `approve_gate` tool's approval-of-pending path; the pending-request mechanism is kept as a CEO-queueing surface but resolves through this tool).
  - `send_back_stage` — already exists; routes through the same primitive with `direction='send_back'`.
  - `request_gate_advance` — queues a pending request; when resolved, it becomes an `advance_gate` call.
- **Orchestrator never calls gate services directly.** It fires an event (`post_task_completion`) and the event handler decides whether to advance/send_back based on QA routing + authority.
- **Ledger every gate mutation.** No service-level backdoor.

## Proposed slice — "Slice F: one gate primitive"

**Scope:** consolidate `approveAdvancement` + `directAdvance` into one internal function; wire three tools; remove orchestrator's direct calls.

**Files touched:**

- `server/services/gateService.js` — collapse into `transitionStage` + `afterStageTransition`.
- `server/services/dex/toolRegistry/gate.js` — refactor tool wiring.
- `server/services/orchestratorService.js` — remove direct `directAdvance` calls; emit events instead.
- `server/routes/gates.js` — route to the unified tool via `toolbelt.invoke`.
- Tests: extend `tests/gate-completion-hook.test.ts` with the three tool paths + cross-path idempotency.

**Blast radius:** every stage transition in the system. Medium — mostly internal refactor, behaviour preserved.

**Dependencies:** naturally pairs with Slice A (dispatch unification) — both slices remove orchestrator's direct service calls.

**Estimated size:** 2-3 files changed, ~200 lines of delta, ~10 tests. 1-2 day slice.

---

**Consolidates:** #02 fully, some of #03 (deliverable review no longer auto-fires gate transitions — it emits an event), aligns with cross-cutting observation C (every mutation is a tool).
