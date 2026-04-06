# Phase 3: Schedule Dialog + Entry Points

## ScheduleDialog Component

Reusable modal for creating/editing work queue items. Used from Calendar, Project Detail, Dashboard, and Chat.

### File: `src/components/ui/ScheduleDialog.tsx`

### Props

```typescript
interface ScheduleDialogProps {
  open: boolean
  onClose: () => void
  onSchedule: (job: CreateJobInput) => void
  defaultType?: 'task' | 'pipeline' | 'scan' | 'general'
  defaultProjectId?: string
  defaultTaskId?: string
  defaultTime?: Date
  defaultTitle?: string
  defaultDescription?: string
  bulkMode?: boolean              // for scheduling multiple tasks at once
  bulkItems?: BulkScheduleItem[]  // pre-filled items for bulk scheduling
  isLoading?: boolean
}
```

### Form Fields

| Field | Component | Required | Notes |
|---|---|---|---|
| **What** | Custom grouped select | Yes | Type selector: Project Task, Full Pipeline, D&V Scan, General Task |
| **Project** | `Select` | If task/pipeline | Populated from projects list |
| **Task** | `Select` | If task type | Populated from project's queued tasks |
| **Title** | `Input` | Yes (auto-filled for task/pipeline) | Editable |
| **Description** | `Textarea` | If general type | The prompt/instructions for Dex |
| **When** | Radio group | Yes | Now / Specific Time / Recurring |
| **Date + Time** | Native date + time inputs | If "Specific Time" | Pre-filled if clicked from calendar slot |
| **Recurring** | Cron builder | If "Recurring" | See below |
| **Duration** | Number input | No | Estimated minutes (auto-filled with type default) |
| **Model** | `ModelSelector` | No | Override model (shows gateway models) |
| **Priority** | `Select` | No | Critical / High / Medium / Low (default: medium) |
| **Budget cap** | `Input` (number) | No | Max USD per execution |
| **Notify on complete** | `Select` | No | None / Dashboard / Telegram / Both |

### Conflict Detection

When a time is selected, the dialog queries `GET /api/work-queue/conflicts?at={iso}&duration={min}`.

If conflicts exist, show inline warning:

```
⚠️ 2 jobs already scheduled at this time:
  • Auth Module (10:00 PM, ~30 min)
  • CDR Integration (10:00 PM, ~30 min)

[Schedule anyway]  [Auto-stagger →]
```

**Auto-stagger:** Appends the new job after existing jobs end, based on `estimated_duration_min`. Example: if two 30-min jobs start at 10:00 PM, auto-stagger offers 11:00 PM. Applies a 5-minute gap between staggered jobs.

### Bulk Scheduling

For "run all queued tasks in this stage tonight" or similar multi-item scheduling.

**Bulk mode UI:**
- Shows a table of items to schedule (task title, project, type)
- Shared time/model/priority settings apply to all
- Auto-stagger option: spread jobs sequentially with estimated durations
- Individual override: click a row to adjust its time or model
- Submit calls `POST /api/work-queue/bulk`

**Entry points for bulk:**
- Project Detail: "Schedule all [stage] tasks" button
- Calendar: multi-select + "Schedule selected"
- Chat: "Schedule all build tasks for tonight"

### Cron Builder (inside ScheduleDialog)

**Presets (radio/chip selection):**
- Every day at `[time picker]`
- Every weekday at `[time picker]`
- Every `[Mon/Tue/.../Sun]` at `[time picker]`
- Every `[N]` hours

**Advanced:** Toggle to show raw cron expression input with validation preview: "Next 3 runs: ..."

### Quick Presets (chips)

When opened from Project Detail or Chat, show preset chips above the form:
- **Tonight 10pm**
- **Tomorrow 9am**
- **This weekend**
- **Custom...**

Clicking a preset fills the form and shows one-click "Schedule" button.

---

## Entry Point 1: Project Detail Page

### Task Action Menu

In `StageContent.tsx`, each task row's action menu (⋮):

```
Run Now          ▶  (existing)
Schedule...      📅  (opens ScheduleDialog pre-filled)
Stop             ⏹  (existing, for running tasks)
Reset            ↺  (existing)
Delete           🗑  (existing)
```

### Stage Bulk Action

Above each stage's task list, next to existing controls:

```
[Schedule all queued tasks ▾]
  └── Tonight 10pm
  └── Tomorrow 9am
  └── Custom time...
```

Opens ScheduleDialog in bulk mode with all queued tasks from that stage.

### Scheduled Task Indicator

Tasks with pending work_queue entries show:
- Clock icon (🕐) + scheduled time next to the status badge
- Subtle cyan left-border glow on the task row
- Tooltip: "Scheduled for tonight at 10:00 PM"

### Pipeline Schedule

Split-button next to "Run Pipeline":

```
[▶ Run Pipeline  ▾]
  └── Run Now
  └── Schedule Tonight (10pm)
  └── Schedule Tomorrow (9am)
  └── Schedule Custom...
```

### Scheduled Work Panel

Below stage tasks, collapsible:

```
📅 Scheduled Work (3)  ▾
┌─ Tonight 10:00 PM — Auth Module (Sonnet 4)  [Pause] [Cancel]
├─ Tonight 10:00 PM — CDR Integration (Sonnet 4)  [Pause] [Cancel]
└─ Tomorrow 9:00 AM — Payment Reconciliation (Opus 4)  [Pause] [Cancel]
```

Running jobs show [Stop] instead of [Pause].

### Data Source

```typescript
const scheduledQ = useQuery({
  queryKey: ['work-queue', 'project', projectId],
  queryFn: () => listJobs({ projectId, status: 'queued,scheduled,running,paused' }),
})
```

---

## Entry Point 2: Dashboard Widget

### Component: `CalendarWidget.tsx` (~150 lines)

**7-Day Strip:**
- Horizontal row of 7 day cards (today + next 6)
- Each: day name, date, item count, colour dots for job types
- Today highlighted with cyan border + glow
- Click day → navigate to `/calendar` focused on that day

**Today's Activity:**
- Running now: task title + elapsed timer + model badge
- Up next: next scheduled job with time
- Completed today: count + total spend

**Completion Notifications:**
When a `job:completed` or `job:failed` event arrives via SSE:
- Toast notification with job title + status
- Widget updates counts in real-time
- Failed jobs: red toast with error summary

**Quick Schedule:** `+ Schedule` button opens ScheduleDialog

### File: `src/features/dashboard/CalendarWidget.tsx`

---

## Entry Point 3: Discover Page

Update existing scheduler controls to use unified scheduler:
- "Scheduler Running/Stopped" → `/api/scheduler/status`
- Start/Stop buttons → `/api/scheduler/start` and `/api/scheduler/stop`
- Monthly budget → moves to scheduler settings
- Scan profiles with schedules → auto-create work_queue entries on save

---

## Responsive Behaviour

| Viewport | Dialog style |
|---|---|
| Desktop (>768px) | Centered modal, 480px max-width |
| Fold inner (500–768px) | Centered modal, full-width with padding |
| Fold front (<500px) | Full-screen bottom sheet, slide up |

All form fields: 44px min touch targets on mobile.

_Last updated: 2026-04-05_
