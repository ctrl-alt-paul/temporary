# Calendar & Scheduler — Feature Docs

## Overview
Unified scheduling system for Project Studio. Allows CEO to schedule project tasks, D&V scans, and general work items — from the Calendar page, Project Detail, Chat, or Dashboard.

## Wireframes
Published: https://olive-mosaic-4bjn.here.now/

## Phases

| Phase | Docs | What it delivers |
|---|---|---|
| **1: Work Queue + Scheduler** | [01-work-queue.md](01-work-queue.md), [02-scheduler-service.md](02-scheduler-service.md) | DB tables (work_queue + job_run_log), unified scheduler, budget enforcement, stop/pause/resume, notifications |
| **2: Calendar Page** | [03-calendar-page.md](03-calendar-page.md) | New `/calendar` route, 7-day default, month, agenda views, job detail with run log, Fold-aware responsive |
| **3: Schedule Dialog + Entry Points** | [04-schedule-dialog.md](04-schedule-dialog.md) | Reusable schedule modal with conflict detection + auto-stagger, bulk scheduling, Project Detail + Dashboard integration |
| **4: Chat-to-Schedule** | [05-chat-scheduling.md](05-chat-scheduling.md) | Natural language scheduling from Dex Chat and Project Chat, bulk from chat, notification preferences |

## Dependencies
- Phase 1 is standalone (backend only)
- Phase 2 depends on Phase 1 (needs work queue API)
- Phase 3 depends on Phase 2 (dialog used on calendar + other pages)
- Phase 4 depends on Phase 1 (needs work queue API, independent of UI phases)

## Key Decisions
- **Default view: 7 days** (not month) — CEO wants the upcoming week at a glance
- **Scheduler is pure code** — no LLM in the tick loop, zero token cost for scheduling
- **Absorb scanScheduler.js** — unified work queue replaces the scan-specific scheduler
- **Chat scheduling covers ALL work** — project tasks, scans, and general Dex tasks
- **General jobs** — `type: 'general'` for arbitrary Dex tasks (research, briefings, reports)
- **Job run log** — every execution logged for historical cost queries and debugging
- **Conflict detection + auto-stagger** — dialog warns on overlap, offers to spread jobs sequentially
- **Stop = same as task stop button** — running jobs can be killed, following existing stop flow
- **Pause/Resume for recurring** — pause without losing cron config
- **Budget enforcement** — pre-flight check against recent average, auto-pause on repeated overspend
- **Notifications** — dashboard (SSE) and/or Telegram, configurable per job
- **Bulk scheduling** — from Project Detail (stage), Calendar, and Chat
- **Duration estimates** — `estimated_duration_min` per job, defaults by type, drives calendar block height
- **All times in AEST** — UI always renders in Paul's timezone regardless of job timezone field
- **Mobile: Fold-aware** — front screen (<500px) = single-day view, inner screen (500–768px) = full week view

## File Locations (when built)

### Backend
- `server/db/migrations/036_work_queue.sql`
- `server/db/migrations/037_job_run_log.sql`
- `server/services/workQueueService.js` — CRUD + query + conflict detection + bulk
- `server/services/jobRunLogService.js` — run log CRUD + cost aggregation
- `server/services/schedulerService.js` — tick loop, dispatch, budget, notifications (replaces scanScheduler.js)
- `server/routes/workQueue.js` — REST API
- `server/routes/scheduler.js` — start/stop/status

### Frontend
- `src/features/calendar/` — CalendarPage + all view components
- `src/features/dashboard/CalendarWidget.tsx` — dashboard integration
- `src/services/WorkQueueService.ts` — API client
- `src/components/ui/ScheduleDialog.tsx` — reusable schedule modal
- `src/components/chat/ScheduleConfirmCard.tsx` — chat confirmation card

_Last updated: 2026-04-06_
