# Modularity map — files to split

**Date:** 2026-04-20
**Source of truth:** this file. One short doc, not a series of deep dives.
**Purpose:** drive refactor slices. Each row here = one slice that splits a file into smaller, focused modules.

## Rules

- Hard cap: 700 lines per file (from CLAUDE.md). Target: <400.
- Every split keeps tests green. No functional regressions.
- Correctness bugs found during a split (e.g. dead imports, unreachable code paths) get fixed in the same slice — the split surfaces them naturally.

## Current state — files over the cap

### Server (`server/services/`)

| # | File | Lines | Over by | Priority |
|---|---|---|---|---|
| 1 | `taskRunnerService.js` | 1052 | 50% | 🔴 split first |
| 2 | `orchestratorService.js` | 916 | 31% | 🔴 second |
| 3 | `projectService.js` | 875 | 25% | 🟡 |
| 4 | `cliTaskRunner.js` | 753 | 8% | 🔵 |

Approaching the cap (>600, likely to blow it soon):

| # | File | Lines | Headroom |
|---|---|---|---|
| 5 | `dex/heartbeatService.js` | 698 | 2 lines |
| 6 | `schedulerService.js` | 696 | 4 lines |
| 7 | `workQueueService.js` | 675 | 25 lines |
| 8 | `cliEngineService.js` | 656 | 44 lines |
| 9 | `costService.js` | 646 | 54 lines |
| 10 | `dex/e2eSmokeService.js` | 591 | 109 lines |

### Frontend (`src/`)

| # | File | Lines | Over by | Priority |
|---|---|---|---|---|
| A | `features/chat/ChatPage.tsx` | 1725 | 146% | 🔴 wildly over |
| B | `features/project/ProjectChatPage.tsx` | 1128 | 61% | 🔴 |
| C | `features/status-bar/GitOperationsDialog.tsx` | 864 | 23% | 🟡 |
| D | `features/ideas/IdeasLabPage.tsx` | 862 | 23% | 🟡 |
| E | `features/project/StageSettingsDialog.tsx` | 858 | 23% | 🟡 |
| F | `features/project/StageContent.tsx` | 850 | 21% | 🟡 |
| G | `components/ui/ScheduleDialog.tsx` | 711 | 2% | 🔵 |

Approaching cap:
- `features/proposals/ProposalDetail.tsx` (667), `features/dex/components/DexGuidePanel.tsx` (658), `features/calendar/JobDetailPanel.tsx` (642), `features/project/ProjectDetailPage.tsx` (621), `features/workspace/WorkspaceBrowserPage.tsx` (608), `features/project/ProjectChatCanvas.tsx` (600).

---

## Split plans — the top 5

### Slice M1 — `taskRunnerService.js` (1052 lines → ~5 files, each <300)

**What's inside today** (from `grep -n "^// ─── X ───"`):
- Constants + module state (L1-77)
- SSE progress emitter (L78-106)
- File path extraction (L116-146)
- Veto short-circuit (L147-184)
- Attempt tracking helpers (L185-212)
- `sendWithStallDetection` core (L213-279)
- `runTask` / `executeTask` / `executeTaskInner` (L280-484) — the dispatch heart
- `runStandardTask` (L485-586) — OC gateway path
- `runEngineeringTaskWithValidation` (L587-725) — engineering path
- `runQaTaskWithValidation` (L726-842) — QA path (**dead `processQaCompletion` import at L35 — the load-bearing bug**)
- `captureDeliverable` (L843-877)
- `runPipeline` / abort / cancel (L878-981)

**Proposed split:**
- `taskRunnerService.js` (orchestrator only — `runTask`, `executeTask`, `executeTaskInner`) — target ~250 lines.
- `taskRunner/standardTask.js` — `runStandardTask` + helpers, ~150 lines.
- `taskRunner/engineeringTask.js` — `runEngineeringTaskWithValidation`, ~200 lines.
- `taskRunner/qaTask.js` — `runQaTaskWithValidation` + **correctly wires `processQaCompletion`** (fixes concern #04 as a side-effect), ~180 lines.
- `taskRunner/deliverableCapture.js` — `captureDeliverable` + validation helpers, ~100 lines.
- `taskRunner/pipelineEntry.js` — `runPipeline` / abort / status re-exports, ~80 lines.
- `taskRunner/sseProgress.js` — `emitProgress`, SSE client management, ~50 lines.

**Correctness fixes landed in this slice** (because the split makes them obvious):
- Wire `processQaCompletion` from dead import at L35 into `runQaTaskWithValidation`.
- (Likely) surface any other dead imports or unused code paths.

### Slice M2 — `orchestratorService.js` (916 lines → ~4 files)

**What's inside today:**
- Re-exports from prior extractions (L28-69) — partial split already done.
- Playbook reading (L75-165)
- Prompt construction (L167-249)
- Task generation (L252-349)
- **Deliverables: create, get, review, updateValidation** (L350-722) — 373 lines — biggest cluster. `reviewDeliverable` (L510) alone is ~200 lines and contains the auto-advance-gate logic that's entangled with concern #02.
- Engineering completion / approve / reject (L726-907)

**Proposed split:**
- `orchestratorService.js` — re-export surface, ~100 lines.
- `orchestrator/playbook.js` — playbook reading, ~80 lines.
- `orchestrator/prompt.js` — `buildTaskPrompt` + helpers, ~100 lines.
- `orchestrator/taskGeneration.js` — `buildTaskGenerationPrompt`, ~100 lines.
- `orchestrator/deliverables.js` — `createDeliverable`, `getDeliverable`, `updateDeliverableValidation`, ~150 lines.
- `orchestrator/deliverableReview.js` — `reviewDeliverable` — the auto-advance logic — ~200 lines. Isolated so concerns #02 and #03 can be consolidated in a follow-up slice.
- `orchestrator/engineeringCompletion.js` — `processEngineeringCompletion`, `approveEngineeringTask`, `reject*` — ~180 lines.

### Slice M3 — `ChatPage.tsx` (1725 lines → ~6 files)

**What's inside today:**
- Allowed attachment types / constants (L26-47)
- Session + model selection helpers (L48-80)
- Draft + queue persistence (L76-117)
- `Chat` component (L117+)

**Proposed split:**
- `ChatPage.tsx` — composition layer, <300 lines.
- `chat/ChatMessageList.tsx` — message rendering, ~200 lines.
- `chat/ChatInput.tsx` — composer + send/enqueue logic, ~200 lines.
- `chat/ChatAttachments.tsx` — file/image handling, ~150 lines.
- `chat/useChatDraft.ts` — draft persistence hook, ~100 lines.
- `chat/useChatQueue.ts` — queue persistence hook, ~100 lines.

### Slice M4 — `ProjectChatPage.tsx` (1128 lines → ~4 files)

Similar pattern to M3 but project-scoped. Extract per-project chat helpers, task-context injection, proposal-context panel.

### Slice M5 — `projectService.js` (875 lines → ~3 files)

**What's inside today** (from earlier read):
- Re-exports (L26-30)
- `cleanupProject` (L555-590)
- `deleteProjectRecords` (L592-674) — expanded this session
- `returnToIdeas`, `archiveProject`, `unarchiveProject`, `deleteProject` (L625-730)
- Dex reviews (L723-?)
- Plus many smaller utilities earlier in the file.

**Proposed split:**
- `projectService.js` — CRUD + re-exports, ~250 lines.
- `project/lifecycle.js` — `cleanupProject`, `deleteProjectRecords`, `deleteProject`, `archiveProject`, `unarchiveProject`, `returnToIdeas`, ~300 lines.
- `project/reviews.js` — Dex review helpers, ~150 lines.

---

## Execution order

**Start with M1 + M2 together** — they're paired, both touch the dispatch concern, M1's QA wiring depends on the shape M2 settles on for `reviewDeliverable`.

After M1 + M2:
- **M5** (projectService) — low-risk win, removes a 875-line file.
- **M3 + M4** (chat pages) — frontend win, biggest line reduction in the codebase.
- **Then the others** (heartbeat, scheduler, etc.) in priority order as they each approach the cap.

## What we're NOT doing in a refactor slice

- Adding new features.
- Changing DB schemas.
- Adding new settings.
- Changing the public API surface of any module (keep existing imports working — use barrel re-exports if needed).

Refactor slices are **size reduction + concern isolation only**. Any correctness fix that falls out is a bonus and lives in the same commit.

## Naming convention

- Original file keeps its name + becomes the composition layer.
- Extracted modules live in a same-name subfolder (e.g. `taskRunner/` next to `taskRunnerService.js`).
- Each extracted module has one clear concern. If a split produces another >400-line file, split again.

---

## Status — tracked in git, not in this doc

This file doesn't track "slice M1 done" etc. The git log is the source of truth. Search for `refactor(slice-m1)` etc. commit prefixes to see what's shipped.

_Last updated: 2026-04-20._
