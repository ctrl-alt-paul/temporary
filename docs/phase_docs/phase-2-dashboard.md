# Phase 2: Dashboard

Build the main dashboard page with all widgets.

## Goals

- [ ] Agent overview widget (count, active, idle, offline)
- [ ] Token usage summary widget (today, week, total)
- [ ] Cron job status widget (active jobs, errors)
- [ ] Pairing requests widget (pending requests list)
- [ ] Top issues widget (active errors/warnings)
- [ ] Agent list widget (name, icon, sessions, token usage, status)
- [ ] Cron schedules list widget
- [ ] Gateway log widget (tail of recent logs)

## Deliverables

- Dashboard page at `/`
- All widgets as reusable components
- Polling intervals set (5s sessions, 30s cron, 2s logs)
- Data services wired to components

## Widget Components

```
src/components/features/dashboard/
├── AgentOverview.tsx
├── TokenUsageSummary.tsx
├── CronStatusWidget.tsx
├── PairingRequestsWidget.tsx
├── TopIssuesWidget.tsx
├── AgentListWidget.tsx
├── CronSchedulesWidget.tsx
└── LogTailWidget.tsx
```

## Data Flow

- Dashboard page uses React Query hooks
- Services fetch from Gateway
- Components render cached data
- Auto-refresh via query invalidation
