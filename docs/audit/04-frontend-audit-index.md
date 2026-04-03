# Frontend Audit — Project Detail Page
**Date:** 2026-04-02  
**Scope:** Task execution UI updates, session dialogs, task detail views, edge cases  
**Files audited:** 11 frontend files (~6,900 lines), 3 backend files for context

## Audit Documents

| Doc | Focus | Issues |
|-----|-------|--------|
| [05-task-status-reactivity.md](./05-task-status-reactivity.md) | Task status not reflecting in UI after manual run or pipeline execution | 7 issues (2 HIGH, 3 MEDIUM, 2 LOW) |
| [06-session-dialogs-audit.md](./06-session-dialogs-audit.md) | Session viewer and CLI session dialogs — live history, correctness, edge cases | 8 issues (1 HIGH, 4 MEDIUM, 3 LOW) |
| [07-task-detail-views-audit.md](./07-task-detail-views-audit.md) | Task expanded details, deliverable panel, activity/summary for completed tasks | 6 issues (1 HIGH, 3 MEDIUM, 2 LOW) |
| [08-edge-cases-general.md](./08-edge-cases-general.md) | Cross-cutting edge cases, race conditions, UX gaps | 9 issues (1 HIGH, 4 MEDIUM, 4 LOW) |

## Summary

| Severity | Count |
|----------|-------|
| 🔴 HIGH | 5 |
| 🟡 MEDIUM | 14 |
| 🔵 LOW | 11 |
| **Total** | **30** |

## Priority Fix Order

1. **T1 (HIGH)** — SSE not connected for manual runs when page loads mid-execution → task stuck visually
2. **S1 (HIGH)** — SessionViewerDialog doesn't poll/refetch for OC gateway tasks → stale history
3. **T5 (HIGH)** — `task_complete` SSE event doesn't include `sessionKey` → Session button can break
4. **D1 (HIGH)** — Completed non-engineering tasks show no deliverable content at all
5. **E1 (HIGH)** — Race condition: `handleRunTask` returns before SSE is connected → misses `task_started`
6. All MEDIUM issues (stabilise refresh, fix dialog edge cases, improve completed task view)
7. LOW issues (cosmetic, minor UX)

_Last updated: 2026-04-02_
