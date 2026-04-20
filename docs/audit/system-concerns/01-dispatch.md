# Concern #01 — Task dispatch

**Priority:** 🔴 critical. This is the root architectural duplication that causes several of the correctness bugs in this audit (QA routing #04, retry drift #05, deliverable-review divergence #03, telemetry gaps #07).

## What this does, in plain English

When a task is ready to run, *something* picks it up, assigns it to the right engine + model, spawns the work, captures the output, validates it, writes a deliverable, and marks the task done. That end-to-end lifecycle is "dispatch". PS today has **two** code paths that do this, and they've drifted.

## The two paths

### Path 1 — `pipelineExecutor` (the legacy stage loop)

`server/services/pipelineExecutor.js:61` — `executePipeline(pipelineId, projectId, startIdx, abortController, runCtx)`.

Walks the stage order (`STAGE_ORDER`), for each stage: fetches tasks, dispatches each one via `runTask`, runs QA routing on test-stage completion (line 283), auto-advances the gate when the stage is done (`directAdvance`), moves to the next stage. Handles `qa_auto_resume` (line 301 — rolls back to `build` when QA says Fix Required).

**Entry points:**
- `taskRunnerService.runPipeline` (L892) — exposed as the "Run Pipeline" button in the project detail page.
- `schedulerService.dispatch` (L453) — when a work_queue row's `type='pipeline'`.

**Callers in practice:** the CEO's manual "Run Pipeline" button. Scheduler dispatches `type='pipeline'` rows only when a plan materialiser created a pipeline job — which is rare because most plans materialise `type='task'` rows one per task, not a single pipeline row per plan.

### Path 2 — scheduler + `runTask` (the modern one-task-at-a-time path)

`server/services/schedulerService.js:448` — `taskRunner.runTask(job.task_id, runCtx)`.

The scheduler tick picks up due `work_queue` rows where `type='task'`, resolves the ctx, calls `runTask` directly — one task per invocation. No stage loop, no gate advance, no QA routing. When the task finishes, the orchestrator decides what's next (auto-approve? directAdvance? nothing?) based on deliverable + task status + stage task completion.

**Entry points:**
- `schedulerService.dispatch` (L448) — the primary path under autonomous/supervised/continuous.
- `taskRunnerService.runTask` (L294) — direct call from UI (Run Task button) or from the smoke harness.

**Callers in practice:** everything. Scheduler-driven projects, manual Run Task on a single task, the smoke harness.

### Divergences between the two paths

| Capability | `pipelineExecutor` path | scheduler+`runTask` path |
|---|---|---|
| QA bug routing | Yes (L283) | **No** — import exists (taskRunnerService.js:35) but call missing |
| Auto-advance gate | Yes — calls `directAdvance` after stage done | Via `orchestratorService.reviewDeliverable` auto-fire on deliverable approval — indirect, different trigger |
| Stage send-back on QA fail | Yes — `si = STAGE_ORDER.indexOf('build') - 1` (pipelineExecutor.js:310) | **No** — stages just progress |
| `qa_auto_resume` handling | Yes (L301) | **No** |
| Cancellation | Yes — `cancelPipelineImpl` | Partial — cancel affects the running task, not the broader plan |
| SSE events | `task_started`, `task_complete`, `pipeline_complete` | `task_started`, `task_complete` (no `pipeline_complete`) |
| Retry on failure | Via `runTask` inner retry | Same retry; no pipeline-level retry orchestration |

Each divergence is a place where the scheduler path silently does less than the CEO might expect from the pipeline metaphor.

## Observed impact

- **QA routing gap (Concern #04).** Scheduler-driven QA tasks ship broken code.
- **Retry drift (Concern #05).** Scheduler marks `work_queue.status='failed'` on a first-attempt failure; the retry succeeds at the `tasks.status` level but the stale `work_queue.status` poisons predecessor checks for downstream tasks.
- **Deliverable auto-advance surprises.** Under the scheduler path, a deliverable approval triggers `orchestratorService.reviewDeliverable` → `directAdvance` regardless of QA recommendation — the pipeline path's `processQaCompletion` guard is skipped (same as Concern #04).
- **Telemetry inconsistency.** Some audits fire from `executePipeline` (stage-scoped), others from `orchestratorService`, others from `heartbeatService`. Chat messages show up twice or not at all depending on which path fired (Concern #07).

## Duplications / contradictions / gaps

1. **Two entry points for the same operation.** `runTask` vs `runPipeline` — both can be entry points for "work on this project." They should be composed, not parallel.
2. **Dead import.** `taskRunnerService.js:35` imports `processQaCompletion` — indicates the consolidation was started and abandoned.
3. **Scheduler dispatches two kinds of jobs** (`type='task'` vs `type='pipeline'`) using the same `work_queue` table but routing to incompatible engines. Plan materialiser creates `type='task'` rows only; `type='pipeline'` is barely used. Architectural vestige.
4. **No "one state machine" definition.** The stage progression logic lives partly in `executePipeline` (stage loop), partly in `orchestratorService` (auto-advance on deliverable approval), partly in `gateService` (the actual stage flip). Three places for one concern.

## Consolidation — one pipeline, not two

**Proposed end-state:**

- **One dispatch path:** `runTask`. Every task invocation (manual, scheduled, pipeline-driven, smoke-driven) goes through it.
- **Stage progression as a side-effect of task completion.** When a task completes and it was the last of its stage, the orchestrator's post-completion hook decides: (a) auto-approve deliverable, (b) check QA recommendation if test stage, (c) send_back_stage if Fix Required, (d) directAdvance if Ship and authority allows. All this lives in ONE orchestrator function, not scattered across `executePipeline` + `orchestratorService.reviewDeliverable`.
- **Retire `executePipeline`** as an entry point. If the CEO wants to bulk-run a stage, `runPipeline` becomes a thin wrapper that queues work_queue rows for every task in the stage and lets the scheduler dispatch them — no parallel execution path.
- **Keep `work_queue.type='pipeline'` OR drop it.** Decision point in the slice — it's barely used, so deletion is cleanest.

## Proposed slice — "Slice A: one pipeline"

**Scope:** unify dispatch into `runTask`. Fold QA routing and stage advance into the post-completion hook. Retire `executePipeline` entry points (keep the module while we verify the "Run Pipeline" button doesn't regress).

**Files touched:**

- `server/services/taskRunnerService.js` — `runQaTaskWithValidation` calls `processQaCompletion`; `runTask` post-completion hook owns stage advance.
- `server/services/pipelineExecutor.js` — delegates to `runTask`; stage loop becomes a work_queue enqueue helper.
- `server/services/orchestratorService.js` — auto-advance logic removed from `reviewDeliverable` (or gated so it runs only when caller isn't the unified post-completion hook, to avoid double-fire).
- `server/services/schedulerService.js` — drop or deprecate `type='pipeline'` branch.
- Tests: new `tests/dispatch-unification.test.ts` drives both entry points and asserts identical audit trails.

**Blast radius:** every task dispatch in the system. Significant. Must ship with end-to-end smoke + all existing pipeline tests green.

**Absorbs:** Concern #04 (QA routing) naturally falls out of this. Concern #03 (deliverable review auto-advance) likewise. Recommend merging those into this single slice.

**Estimated size:** 4-6 files changed, ~300-500 lines of delta, ~15-20 tests added/modified. One focused 2-3 day slice.

---

**Consolidates:** #04 fully, much of #03, part of #07 (telemetry consistency), part of #10 (lifecycle event ordering).
