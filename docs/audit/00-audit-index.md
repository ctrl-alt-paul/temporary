# Project Studio — Audit Index

**Date:** 2026-04-02  
**Auditor:** Dex  

---

## Backend — Task & Pipeline Flow Audit

| Doc | Focus | Issues |
|-----|-------|--------|
| [01-manual-run-task-audit.md](./01-manual-run-task-audit.md) | Manual "Run Task" flow — pre-flight, engine routing, 5 execution paths, abort, reset, auto-retry | 10 (2M, 8L) |
| [02-pipeline-audit.md](./02-pipeline-audit.md) | Pipeline execution — init, stage loop, task loop, cancel, resume, SSE, restart recovery | 13 (4M, 9L) |
| [03-gates-sendback-audit.md](./03-gates-sendback-audit.md) | Gates, send-back, status transitions, deliverable review | 10 (1H, 2M, 7L) |

## Frontend — Project Detail Page Audit

| Doc | Focus | Issues |
|-----|-------|--------|
| [04-frontend-audit-index.md](./04-frontend-audit-index.md) | Frontend audit index with priority fix order | — |
| [05-task-status-reactivity.md](./05-task-status-reactivity.md) | Task status not reflecting in UI after manual run or pipeline execution | 7 (2H, 3M, 2L) |
| [06-session-dialogs-audit.md](./06-session-dialogs-audit.md) | Session viewer and CLI session dialogs — live history, engine support, edge cases | 8 (1H, 4M, 3L) |
| [07-task-detail-views-audit.md](./07-task-detail-views-audit.md) | Task expanded details, deliverable panel, activity/summary for completed tasks | 6 (1H, 3M, 2L) |
| [08-edge-cases-general.md](./08-edge-cases-general.md) | Race conditions, UX gaps, cross-cutting concerns | 9 (1H, 4M, 4L) |

---

## Full Issue Summary

| Severity | Backend | Frontend | Total |
|----------|---------|----------|-------|
| 🔴 HIGH | 1 | 5 | **6** |
| 🟡 MEDIUM | 8 | 14 | **22** |
| 🔵 LOW | 24 | 11 | **35** |
| **Total** | **33** | **30** | **63** |

---

## Top Priority Fixes (All HIGHs)

| ID | Source | Description |
|----|--------|-------------|
| G10 | Backend | "Reject with notes" leaves engineering task stuck in `in_progress` — orphaned |
| T1 | Frontend | SSE not connected for manual runs when page loads mid-execution → task stuck visually |
| S1 | Frontend | SessionViewerDialog doesn't poll/refetch for OC gateway tasks → stale history |
| T5 | Frontend | `task_complete` SSE event missed → Session button has no key, silently fails |
| D1 | Frontend | Completed tasks with empty deliverable content show blank panel — no feedback |
| E1 | Frontend | Race condition: Session dialog opens with wrong `isRunning` → no live updates |

---

## Files Audited

### Backend (10 services + index.js)
- `server/index.js` — 159 API routes, task run/abort, pipeline start/cancel/status/SSE, gates
- `server/services/taskRunnerService.js` — Core execution engine (~2,100 lines)
- `server/services/taskService.js` — CRUD, status transitions
- `server/services/taskResetService.js` — Task reset with git revert
- `server/services/orchestratorService.js` — Prompt construction, deliverables, validation
- `server/services/gateService.js` — Gates, send-back, direct advance
- `server/services/validationService.js` — Filesystem validation checks
- `server/services/qaBugRoutingService.js` — QA bug routing
- `server/services/manualWorkService.js` — Manual task claiming
- `server/services/projectService.js` — Project details, task queries

### Frontend (11 files, ~6,900 lines)
- `src/pages/ProjectDetail.tsx` — 2,261 lines (main page, StageContent, DeliverablePanel, TaskExpandedDetails)
- `src/components/project/CliSessionDialog.tsx` — 454 lines (CLI engine transcript viewer)
- `src/components/project/SessionViewerDialog.tsx` — 380 lines (OC gateway session viewer)
- `src/components/project/PipelineLogDialog.tsx` — 345 lines (pipeline run history)
- `src/hooks/usePipelineRunner.ts` — 488 lines (SSE consumer, pipeline state)
- `src/services/GatewayService.ts` — 500 lines (WebSocket client)
- `src/services/TaskService.ts` — 128 lines (task API)
- `src/services/SessionService.ts` — 137 lines (gateway session RPC)
- `src/services/ChatService.ts` — chat history normalization
- `src/pages/Tasks.tsx` — 371 lines
- `src/pages/Activity.tsx` — 127 lines

_Last updated: 2026-04-02_
