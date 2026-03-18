# Phase 3: Activity & Sessions

Build Activity feed and Sessions list pages.

## Goals

- [ ] Activity page showing:
  - Recent agent events
  - Cron job executions
  - System events
  - Filterable by type and time
- [ ] Sessions page showing:
  - Live sessions list via Gateway RPC
  - Session details (agent, channel, status, tokens)
  - Click to resume in Chat
  - Abort session capability

## Activity Page

- `/activity` route
- Chronological event feed
- Filters: agent, type, time range
- Event types: agent_start, agent_end, cron_run, error, etc.

## Sessions Page

- `/sessions` route
- Table with columns: Agent, Channel, Status, Messages, Tokens, Updated
- Row click → navigate to Chat with sessionKey
- Abort button for active sessions

## Components

```
src/components/features/activity/
├── ActivityFeed.tsx
├── ActivityFilter.tsx
└── ActivityItem.tsx

src/components/features/sessions/
├── SessionsTable.tsx
├── SessionRow.tsx
└── SessionDetail.tsx
```
