# System-concerns audit — index

**Date:** 2026-04-20
**Branch:** `system-audit` (local-only; not shipped to remote yet)
**Status:** pivoted from deep-dive docs to a modularity-driven refactor plan.

## For a new session — start here

1. [`modularity-map.md`](./modularity-map.md) — the refactor work queue, with shipped slices + remaining ordered list. Pick the next open 🔴 backend slice.
2. [`../open-issues.md`](../open-issues.md) — centralised issue tracker. Every known bug with root cause + recommended fix + blast radius. Check before starting any slice; log anything new you surface.
3. This index — the 15-concern summary for context.
4. Latest committed state: `git log --oneline system-audit` — should show `a455d12` (L3 QA routing) as the tip.

## Why this exists

Phase E shipped a lot of features. Load-bearing concerns (task dispatch, QA routing, notifications) ended up implemented in multiple places with drift between them. The recent smoke harness (slice 6.5) exposed this: broken code ships because concerns live in two places and only one has the guard.

The original plan was to write 15 deep-dive docs. Dropped — too much documentation, not enough code change. Replaced with the modularity map.

## The actual deliverable

**→ [`modularity-map.md`](./modularity-map.md)** — the list of files to split, in priority order. Every refactor slice = one row in that doc.

## 15 concerns — the to-do list for AI agents

Short list. Each is a known correctness or architectural problem. When an AI is working on a file and encounters one of these, it should fix it in-place as a side-effect of the refactor — not write a new doc about it.

| # | Concern | Priority | What's wrong (one line) |
|---|---|---|---|
| 01 | Task dispatch | 🔴 | Two paths (`pipelineExecutor` vs scheduler → `runTask`) with divergent behaviour. |
| 02 | Gate advance | 🟡 | Three paths (request/approve, direct, sendBack). Partially consolidated via `afterStageAdvance` 2026-04-20. |
| 03 | Deliverable review | 🟡 | Auto-approve vs `review_deliverable` vs CEO approval overlap; rules per autonomy mode unclear. |
| 04 | QA routing | 🔴 | `processQaCompletion` only wired from pipelineExecutor. Fix Required silently treated as Ship. |
| 05 | Retry logic | 🔴 | `work_queue.status` never flips `failed`→`completed` on retry success. Blocks downstream. Plus `here.now` CLI shell-out should be a tool. |
| 06 | Scheduler gating | 🟡 | `checkPlanGate` over-defers on stale wq status. Silent pause with no CEO notification. |
| 07 | Chat + notifications | 🟡 | `heartbeatService` (chat only) and `notificationDispatcher` (templated) duplicate. Standup shows "Shipped: 0" (status filter bug). Global pref forces telegram on chat-only events. |
| 08 | Tier resolution | 🟡 | Plan shows wrong engines when tasks are pinned but created mid-flight. Chat `pin_engine` intent parsed but not wired. |
| 09 | Gate systems | 🟡 | Authority cascade + danger zone + budget gate + quality-floor veto — four overlapping gates, composition undocumented. |
| 10 | Brief→Maintain lifecycle | 🔵 | Audit event ordering inconsistent per stage. No single state machine. |
| 11 | CEO↔Dex chat | 🔴 | Dex Guide shows 25+ prompt examples. Unknown how many resolve end-to-end. Missing tools, broken mappings likely. |
| 12 | Scheduling end-to-end | 🟡 | `plan_project_schedule` / `reschedule_plan` / monitors / calendar — coherent story unknown. |
| 13 | Proposals lifecycle | 🟡 | create/validate/approve/shelve/merge/split — auto-approval rules + routing vague. |
| 14 | Maintain-stage continuous | 🟡 | What continuous mode actually does in maintain is unknown. Wired vs aspirational? |
| 15 | Autonomy modes | 🔴 | manual/supervised/autonomous/continuous — behaviour at each decision point needs evidence-based side-by-side. |

## How refactor + concerns compose

Many of these concerns are **side-effects of file size and duplication**. Splitting `taskRunnerService.js` naturally surfaces the `processQaCompletion` dead import (#04). Splitting `orchestratorService.js` isolates the auto-advance logic that entangles concerns #02 and #03. Splitting `heartbeatService.js` separates the chat-posting from the audit-polling, cleaning up #07.

**Strategy:** execute the refactor slices in `modularity-map.md`. Each slice fixes the concerns that naturally surface. When all 10+ splits land, re-check this list — the remaining concerns get dedicated slices.

## What this audit does NOT produce

- No more deep-dive docs.
- No atlases.
- No "pipeline state machine" document until after consolidation.
- No new architecture proposals beyond the file-split level.

Documentation ages and lies. Modular code doesn't.

## Next step

Read [`modularity-map.md`](./modularity-map.md). First slice is **M1 — split `taskRunnerService.js`** (1052 lines → ~5 files under 300 each). This also fixes concern #04 (QA routing) as a natural side-effect.

_Last updated: 2026-04-20._
