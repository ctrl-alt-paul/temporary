# Phase 4: Chat-to-Schedule

## Two Chat Surfaces

| Surface | Page | Canvas system? | How scheduling works |
|---|---|---|---|
| **Dex Chat** | `/chat` | No | Dex detects intent → calls API → shows confirmation card |
| **Project Chat** | `/projects/:id/chat` | Yes (ps:extract) | Same as Dex Chat, plus canvas extraction for task + schedule |

## What Can Be Scheduled From Chat

**Project work:**
- "Schedule the Bankaroo engineering tasks for tonight at 10pm"
- "Run the pipeline for Project Studio tomorrow morning"
- "Queue a competitive scan on fintech for this weekend"

**Bulk from chat:**
- "Schedule all build tasks for tonight"
- "Run everything queued in the test stage tomorrow at 9am"

**General / day-to-day work:**
- "Brief me on CDR API changes tomorrow morning"
- "Research competitor pricing and have a summary ready by Monday 9am"
- "Remind me to review the Bankaroo deliverables at 2pm"
- "Every Monday morning, give me a status update on all projects"

**D&V scans:**
- "Run a market scan for banking APIs tonight"
- "Schedule a weekly competitive scan on Mondays"

## How It Works (Dex Chat)

### Step 1: Dex Detects Scheduling Intent

Dex recognises scheduling language naturally. When scheduling is requested:

1. Extracts: what (type, project, task), when (time/cron), model, priority, notification preference
2. Calls work queue API via `exec` → `curl`
3. For bulk: calls `POST /api/work-queue/bulk`
4. Shows result as structured confirmation card

### Step 2: Notification Preference from Chat

Dex can ask or infer notification preference during scheduling:

- Paul says "let me know when it's done" → `notify_on_complete: 'telegram'`
- Paul says "ping me on Telegram with a summary" → `notify_on_complete: 'telegram'`
- Paul says "just run it" → `notify_on_complete: 'dashboard'` (default)
- Paul says "send me the results" → `notify_on_complete: 'both'`

Dex includes the appropriate `notify_on_complete` value when creating the job.

### Step 3: Confirmation Card in Chat

Dex's response includes a hidden tag. The frontend renders it as a rich card.

**Detection in `MessageBlocks.tsx`:**

```markdown
<!--schedule:created
{
  "jobs": [
    { "id": "wq-abc", "title": "Run Auth Module", "scheduledAt": "2026-04-05T22:00:00+10:00", "type": "task", "model": "claude-sonnet-4-6", "notify": "telegram" }
  ]
}
-->
```

Rendered as `ScheduleConfirmCard`:

```
┌─ 📅 Scheduled ──────────────────────────────────┐
│                                                   │
│  ✓ Auth Module         Tonight 10:00 PM  Sonnet 4 │
│  ✓ CDR Integration     Tonight 10:30 PM  Sonnet 4 │
│  ✓ Payment Recon       Tonight 11:00 PM  Sonnet 4 │
│                                                   │
│  📱 Telegram notification on completion           │
│  [View Calendar]                                  │
└───────────────────────────────────────────────────┘
```

### Step 4: General Jobs (Dex does the work)

For general tasks, Dex creates `type: 'general'` jobs. When fired:
1. Scheduler calls gateway with the prompt
2. Response stored in `result_json` and `notify_summary`
3. Notification sent per `notify_on_complete` setting
4. Paul sees result in dashboard notification, Telegram, or next chat session

## How It Works (Project Chat)

Same as Dex Chat. Additionally, canvas extraction can combine task creation + scheduling:

```
<!--ps:extract
section: proposed_tasks
action: add
content: {"title":"Auth Module","stage":"build","priority":"high","description":"...","schedule":"2026-04-05T22:00:00+10:00","notify":"telegram"}
-->
```

When canvas is applied and task is created, if `schedule` is present, a work_queue entry is auto-created.

## Conflict Handling in Chat

When Dex detects conflicts before creating jobs:

> "There are 2 jobs already at 10pm tonight (CDR sync and report gen, ~45 min total). Want me to schedule after those finish (~10:50 PM), or stack them at 10pm anyway?"

Dex checks `GET /api/work-queue/conflicts` before calling create.

## What Dex Needs to Know (System Prompt Additions)

```markdown
## Scheduling

You can schedule work via the PS work queue API.

### To schedule a project task or pipeline:
POST /api/work-queue with JSON body.

### To schedule multiple items (bulk):
POST /api/work-queue/bulk with array body.

### To schedule a general task (research, briefing, reminder):
POST /api/work-queue with type: 'general', title, description, schedule_type/scheduled_at.

### Before scheduling, check for conflicts:
GET /api/work-queue/conflicts?at={iso}&duration={min}
If conflicts exist, inform Paul and offer to auto-stagger.

### Notification preferences:
Include notify_on_complete: 'dashboard' | 'telegram' | 'both' based on Paul's request.
Default to 'dashboard' unless Paul asks for Telegram/both.

### After creating schedule entries:
Include hidden tag so UI renders confirmation card:
<!--schedule:created { "jobs": [...] } -->

### Common scheduling patterns (all times AEST):
- "tonight" = today at 22:00
- "tomorrow morning" = tomorrow at 09:00
- "this weekend" = Saturday at 10:00
- "every Monday" = cron '0 9 * * 1' recurring
```

## Frontend Components

### `ScheduleConfirmCard.tsx` (~100 lines)

Renders the `<!--schedule:created-->` tag as a card in chat:
- Job list with titles, times, model badges, notification indicator
- "View Calendar" link → `/calendar?focus={date}`
- Status indicators (scheduled ✓, failed ✗)

### Integration into MessageBlocks.tsx

```typescript
if (block.type === 'text' && block.text?.includes('<!--schedule:created')) {
  const match = block.text.match(/<!--schedule:created\s*([\s\S]*?)-->/)
  if (match) {
    const data = JSON.parse(match[1])
    elements.push(<ScheduleConfirmCard key={...} jobs={data.jobs} />)
    textBuffer.push(block.text.replace(/<!--schedule:created[\s\S]*?-->/, '').trim())
    return
  }
}
```

## Error Handling

If scheduling fails:
- Dex explains what went wrong in plain language
- Suggests fix: "The time is in the past — did you mean tomorrow at 10pm?"
- Does NOT include `<!--schedule:created-->` tag (no card renders)
- For bulk: reports which items succeeded and which failed

## Security

- Dex creates jobs via `curl` to local PS API — same security boundary as existing ops
- `created_by: 'dex'` on all chat-created jobs
- Future: autonomy levels could restrict what Dex can schedule without confirmation

_Last updated: 2026-04-05_
