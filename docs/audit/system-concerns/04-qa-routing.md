# Concern #04 — QA routing

**Priority:** 🔴 critical. Load-bearing correctness bug. Any autonomous/supervised project with a QA task can ship broken code without the CEO knowing.

## What this does, in plain English

When a QA task finishes, the QA specialist writes a report at `docs/qa/round-{N}.md` with a line like `Recommendation: Ship ✅`, `Fix Required 🟡`, or `Block 🔴`. If the recommendation is "Fix Required" or "Block", the report also contains a `<!--BUG_FIXES-->` JSON block listing the engineering fixes that need to happen.

The pipeline is **supposed** to parse this report and:
- On **Ship** — advance the gate normally.
- On **Fix Required** — create engineering bug-fix tasks from the BUG_FIXES block, roll the project back to `build` stage, re-run QA after the fixes.
- On **Block** — pause the project, escalate to the CEO.

This is the quality gate that stops bad code from shipping.

## Where it lives today

### The routing logic (correct, but unreachable from the main path)

`server/services/qaBugRoutingService.js` has the full implementation:

- `processQaCompletion(projectId, taskId, projectPath)` — entry point, line 381.
- Parses the recommendation from the report (line 42 regex for `Fix Required 🟡`, line 43 for `Ship ✅`, line 44 for `Block 🔴`).
- Parses the `<!--BUG_FIXES-->` block (line 63).
- On `fix_required` with valid BUG_FIXES: creates engineering tasks + a re-test QA task (line 490).
- Returns `{ action: 'auto_resume' }` when `qa_bug_routing` is set to `auto` (line 511), or `{ action: 'pause' }` for manual review (line 524).

This service is **well-tested and correct**. The problem is it's only called from one place.

### Who actually calls it

`server/services/pipelineExecutor.js:18` imports it, line 283 invokes it inside `executePipeline`:

```
const qaResult = await processQaCompletion(projectId, task.id, projectPath)
```

`server/services/taskRunnerService.js:35` **imports it but never calls it.** The import was added optimistically but the call-site wiring was never landed.

### The two execution paths

| Path | Entry | QA routing fires? |
|---|---|---|
| Legacy "Run Pipeline" button / CEO manual pipeline kick | `taskRunnerService.runPipeline` (L892) → `executePipeline` → `processQaCompletion` ✓ | **Yes** |
| Normal scheduler-driven task dispatch | `schedulerService.dispatch` (L448) → `taskRunner.runTask` → `executeTaskInner` → `runQaTaskWithValidation` (L728) → **never calls `processQaCompletion`** | **No** |

The smoke harness drives via `propose_plan` → `decide_plan(approve_execute)` → plan materialiser creates work_queue rows → scheduler picks them up → `runTask` → `runQaTaskWithValidation`. This is also the path every autonomous / supervised / continuous real project uses. **QA routing never fires for any of them.**

### What happens instead when QA finishes

The task completes normally. `runQaTaskWithValidation` returns. The calling `executeTaskInner` finishes. The orchestrator fires `DELIVERABLE_CREATED`. The deliverable is auto-approved (under autonomous) or approved by the smoke harness (via `review_deliverable(decision='approved')`). Approval triggers `orchestratorService.reviewDeliverable` → auto-advance `directAdvance(test → launch)`.

**Net effect:** a "Fix Required" or "Block" recommendation is silently treated as "Ship".

## Observed impact — the recent smoke proves the bug

The 2026-04-20T07-38 smoke run's QA report at `docs/qa/round-1.md`:

```
## Summary
6/7 tests passing. Recommendation: Fix Required 🟡

## Bugs Found
| # | Severity | Description | ...
| 1 | Medium | Malformed weather responses render NaN°C instead of error state |
```

The report had a valid `<!--BUG_FIXES-->` block with one engineering fix task. The orchestrator ignored it. The project advanced to `launch`, published with the bug still present. Zero engineering fix tasks were created. Zero audit events fired to surface the issue. **The bug would have shipped to production under real-world settings.**

## Duplications / contradictions / gaps

1. **QA routing exists in one path, not the other.** The import at `taskRunnerService.js:35` is dead code today.
2. **Orchestrator's auto-advance doesn't know about QA recommendations.** `orchestratorService.js` around `createDeliverable` fires `directAdvance` on QA deliverable approval without checking the report.
3. **Smoke harness compounds the bug.** `e2eSmokeService.js` calls `review_deliverable(approved)` blindly on every DELIVERABLE_CREATED event, including QA deliverables, pre-empting any manual check.
4. **No audit trail of the gap.** When QA's Fix Required is ignored, nothing logs it. No `QA_RECOMMENDATION_IGNORED` audit, no error, no warning.

## Consolidation — the single source of truth

**One function, one call site per execution path, one audit trail.**

1. Move `processQaCompletion` invocation into `taskRunnerService.runQaTaskWithValidation` so it runs whichever path dispatched the task. Deprecate the call from `pipelineExecutor.js` or reduce it to a delegation (pipeline → runTask).
2. Block `orchestratorService.reviewDeliverable` from auto-firing `directAdvance` on QA deliverables. Instead, it calls `processQaCompletion`; that function owns the stage transition for test-stage tasks.
3. `review_deliverable` tool: when the deliverable's task is QA and the report recommendation is not `ship`, the tool **refuses** auto-approval; only the CEO or `send_back_stage` can resolve it.
4. Smoke harness: before auto-approving a QA deliverable, read the report recommendation. If it's not `ship`, log the recommendation in the smoke report and exit with `E2E_SMOKE_FAILED` + reason `qa_fix_required_ignored`. The smoke is then a fidelity check that QA routing works.
5. Log `QA_RECOMMENDATION_PARSED` audit on every QA completion so the outcome is always in the audit log.

## Proposed slice — "Slice A: one pipeline, one QA gate"

**Files touched (estimated):**

- `server/services/taskRunnerService.js` — wire `processQaCompletion` into `runQaTaskWithValidation`.
- `server/services/pipelineExecutor.js` — remove the duplicate call OR mark it to short-circuit when called from the scheduler path.
- `server/services/orchestratorService.js` — QA deliverable approval no longer auto-advances; delegates to the QA router.
- `server/services/dex/toolRegistry/` — `review_deliverable` refuses QA with recommendation != ship.
- `server/services/dex/e2eSmokeService.js` — QA-recommendation-aware auto-approve.
- Tests: extend `tests/completion-review-hook.test.ts` or create `tests/qa-routing.test.ts` with three paths (ship / fix_required / block) driven by both `runPipeline` and `runTask` entries.

**Blast radius:** every project with a QA task. Fix is required before the next production run.

**Dependencies:** naturally pairs with Concern #01 (dispatch paths) — fixing the two paths resolves this cleanly. Recommend folding into Slice A of #01.

**Open question for CEO:** when `Fix Required`, should the default behaviour be **auto_resume** (auto-create bug-fix tasks + re-dispatch) or **pause** (queue for CEO review of the bug list)? Both are implemented in `qaBugRoutingService`. The setting `qa_bug_routing` (check current value) drives the choice. Recommend `auto_resume` under `autonomous`/`continuous` modes, `pause` under `manual`/`supervised` — autonomy cascade handles it naturally.
