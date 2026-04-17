# Phase E §09 — Calendar Intelligence

**Status:** Draft (2026-04-17)
**Scope:** Turn the calendar from a passive job viewer into Dex's plan-and-execute canvas. Adds `plan_id` to group tasks into scheduled blocks, slot math for back-to-back stacking, composite Dex tools for natural-language scheduling, credits-aware slot selection, cascade shift on overrun, 13 scenarios covered end-to-end.

---

## 1. Gap today

The calendar renders `work_queue` rows well (spec 03 v1 shipped). Dex has scheduling tools (`schedule_job`, `pause_job`, etc.). But:

- Each work_queue row is a standalone job (`type=pipeline|task|...`), with no concept of a **plan** (a sequence of linked tasks).
- Per-task durations not estimated — `DEFAULT_DURATIONS[type]` used as fallback (30m for tasks).
- No composite tool that takes "start at 12pm over 6h" and materialises N linked blocks.
- No cascade-shift when one block runs long.
- No credits-forecast integration at scheduling time.

Phase E §09 closes these.

## 2. Data model

### 2.1 New columns on `work_queue`

```sql
ALTER TABLE work_queue ADD COLUMN plan_id TEXT;
ALTER TABLE work_queue ADD COLUMN plan_sequence INTEGER;
ALTER TABLE work_queue ADD COLUMN depends_on_job_id TEXT;
CREATE INDEX idx_work_queue_plan ON work_queue(plan_id, plan_sequence);
```

`plan_id` groups rows into a plan. `plan_sequence` orders them (0-based). `depends_on_job_id` optionally hard-links a job to its predecessor (automatic cascade shift).

### 2.2 New column on `tasks`

```sql
ALTER TABLE tasks ADD COLUMN estimated_duration_min INTEGER;
```

Populated by the spec agent during `spec.md` generation (TASK_PLAN JSON extended with per-task `estimated_duration_min`). Fallback: heuristic from `task_type` × `complexity_bucket`:

| task_type | S | M | L |
|---|---|---|---|
| scaffolding | 10 | 20 | 40 |
| feature | 15 | 30 | 90 |
| integration | 20 | 45 | 120 |
| wireframe | 15 | 30 | 60 |
| qa | 10 | 20 | 45 |
| launch | 10 | 15 | 30 |
| readme | 5 | 10 | 20 |
| assessment | 10 | 20 | 45 |

### 2.3 No new tables

A plan is "rows sharing a `plan_id`". Lightweight, no relational overhead. Plan-level metadata (name, original brief, aggregate cost) derived or stored in the first `plan_sequence=0` row's `config_json`.

## 3. Slot math

### 3.1 Inputs

- `SLOT_MIN` = `dex_settings.scheduling_slot_min` (default 15 min)
- `start_of_task[0]` = requested start (rounded UP to nearest SLOT_MIN boundary)
- For each task `i`: `estimated_duration_min` from `tasks` column

### 3.2 Formula

```
d_i = max(estimated_duration_min_i, SLOT_MIN)
block_duration_i = ceil(d_i / SLOT_MIN) * SLOT_MIN  // round UP to slot boundary
block_end_i = start_of_task_i + block_duration_i
start_of_task_{i+1} = block_end_i
```

### 3.3 Worked example (Gloworm-like project, 4 tasks, 12pm start)

| # | Task | est (min) | max(est,15) | rounded to 15 | block start | block end |
|---|---|---|---|---|---|---|
| 0 | Scaffold structure | 20 | 20 | 30 | 12:00 | 12:30 |
| 1 | Gameplay loop | 50 | 50 | 60 | 12:30 | 13:30 |
| 2 | Polish & audio | 45 | 45 | 45 | 13:30 | 14:15 |
| 3 | QA pass | 25 | 25 | 30 | 14:15 | 14:45 |

Total 2h 45m. Fits comfortably in a 6h window.

## 4. Packing modes

`dex_settings.scheduling_pack_mode`:

- `strict` (default): each block starts at the computed time, period. If a block finishes early, next block still waits for its scheduled start.
- `pack-forward`: when a block finishes early, next block's scheduled_at is updated to "now"; subsequent blocks ripple forward. Used when CEO explicitly asks "fit as many as possible".

Plan-level override via `config_json.pack_mode`.

## 5. Window constraints

Optional per-plan constraints that the slotting function respects:

| Constraint | Example | Effect |
|---|---|---|
| `window_hours` | "over 6 hours" | Plan must fit; if it doesn't, warn in brief |
| `deadline` | "by Friday 5pm" | Last block's `block_end <= deadline`; warn if infeasible |
| `working_hours` | `{start:"09:00", end:"18:00"}` | Skip to next working-hour window if block would straddle end |
| `skip_weekends` | true | Defer blocks that land on Sat/Sun to Monday |
| `only_during` | [{weekday:"mon", 9, 12}, ...] | Slot only inside explicit windows |
| `exclude` | [{start,end}] (CEO-blocked ranges) | Never overlap these ranges |

Specialist evaluator: for each block's computed start, walk constraints; if violated, shift forward to next valid slot.

## 6. Dex composite tools (new)

All non-danger-zone. Added to `server/services/dex/toolRegistry/scheduling.js` (exists) or new `planScheduling.js`.

### 6.1 `plan_project_schedule`

Read-only. Returns a proposed plan without materialising.

```
input: {
  project_id: string,
  start_at: ISO,
  window_hours?: number,
  deadline?: ISO,
  pack_mode?: 'strict'|'pack-forward',
  working_hours?: {start, end},
  skip_weekends?: boolean,
  engine_pin?: {engine, model},
  include_tasks?: string[],   // task_id whitelist; default = all queued tasks in project
  exclude_tasks?: string[],
}
output: DraftPlan (from §04 §3)
```

Pipeline inside:
1. Read project + queued tasks
2. For each task, run tier resolver in forecast mode at that task's planned `block_start`
3. Slot math per §3, honoring constraints §5
4. Specialist runs quality-floor check with forecast inputs
5. Aggregate into DraftPlan; return

### 6.2 `execute_plan`

Materialises a DraftPlan. Creates N work_queue rows. Requires explicit CEO approval (per §04).

```
input: { draft_plan_id: string (from plan_project_schedule call), immediate?: bool }
output: { plan_id, job_ids: string[], first_dispatch_at }
```

### 6.3 `reschedule_plan`

Cascade shift an existing plan.

```
input: { plan_id, new_start_at?, shift_minutes?, reason }
output: updated job rows (now with new scheduled_at)
```

Shifts every remaining job in the plan by the delta. Jobs already `running` are not affected; jobs already `completed` are untouched.

### 6.4 `cancel_plan`

```
input: { plan_id, reason }
output: { cancelled: number }
```

All `queued` and `scheduled` rows → `cancelled`. Running jobs finish.

### 6.5 `check_feasibility`

Read-only; returns a feasibility verdict for "can we finish project X in window Y with current/forecasted credits and budget?"

```
input: { project_id, start_at?, window_hours?, deadline? }
output: {
  feasible: boolean,
  confidence: 'high'|'medium'|'low',
  cost_estimate: number,
  duration_estimate_min: number,
  concerns: string[],   // "Credits for cursor will dip below 10% at 3pm"
  recommendation: string, // "start 2pm to align with credits reset"
}
```

### 6.6 `create_time_block`

CEO-blocked calendar range (don't schedule anything here).

```
input: { start, end, title, reason? }
output: work_queue row with type='block'
```

Scheduler treats `type='block'` as an exclusion zone — never runs anything during it; plan_project_schedule shifts around it.

**App-level change required**: `workQueueService.VALID_TYPES` (currently `['task','pipeline','scan','generate_tasks','general','system']`) must be extended to include `'block'`. Scheduler tick must short-circuit on `type='block'` rows — treat them as read-only calendar entries (no dispatch). See §12 migration 074.

## 7. Credits-forecast-aware slotting

For each candidate block start, the specialist calls `creditsForecastService.project(provider, at_time)` → estimated percent remaining. If below threshold for that task's resolved tier's provider:

- Try shifting the block to a time when the forecast is healthier (e.g., after reset).
- If within deadline / window, prefer healthier slot.
- If forced to stay, mark `risk: credits_pressure` in DraftPlan.

### 7.1 "Schedule when credits reset" prompt

CEO: "Reschedule remaining tasks for when Claude credits reset"

Dex reads `credits_snapshots.resets_at` for the Anthropic window → picks the earliest slot after reset → re-runs `plan_project_schedule` with `start_at=<reset_time>` → posts DraftPlan for approval.

## 8. Cascade shift on overrun

Scheduler check (runs on each task start + completion):

- When task completes: if `plan_id` exists, compute `actual_end = completed_at`. Compare to planned `block_end`. Delta = `actual_end - planned_block_end`.
- If delta > 0 (overran): shift all remaining plan rows by delta. Update their `scheduled_at` and `next_run_at`.
- Fire `plan.delayed` notification (§05).
- If `pack_mode='pack-forward'` and delta < 0 (finished early): shift remaining rows forward.

`depends_on_job_id` is optional but when set, dispatch is strictly sequential — successor waits for predecessor regardless of `scheduled_at`.

## 9. Calendar UI updates

Small additions to existing calendar components:

- **Plan ribbon**: when a plan is selected (click any block in plan), a thin ribbon highlights all blocks in the same plan; click "View plan" opens a side panel with the full DraftPlan and progress.
- **Plan badge on block**: `◈` icon or mini progress chip `2/4` showing plan position.
- **Drag-to-reschedule cascade**: dragging a block that has `plan_id` asks "Shift this block only, or cascade the rest?" — default cascade.
- **Running-now band**: unchanged structurally; shows `[<plan-name> 2/4]` if the running task is part of a plan.
- **Tooltip on blocks**: adds `engine/model · tier · $cost` (decision record summary).

## 10. 13 scheduling scenarios covered

| # | Prompt | Flow |
|---|---|---|
| 1 | "Start project X at 12pm today" | `plan_project_schedule` with no window → plan slotted back-to-back starting 12pm; DraftPlan; approve → execute |
| 2 | "Plan project X over 6h starting 12pm" | `window_hours=6`; feasibility warning if doesn't fit |
| 3 | "Schedule project X Mon–Fri mornings this week" | `working_hours={9-12}`; spread across 5 days |
| 4 | "Queue safe overnight work" | Scan all projects; tasks with `task_type ∈ safe_list`; pack into overnight window |
| 5 | "Reschedule remaining for when Claude credits reset" | `start_at=resets_at`; re-run planner |
| 6 | "Block 2-4pm Friday" | `create_time_block` |
| 7 | "Finish project X by Friday 5pm within safe budget" | `deadline=...`; budget constraint applied; warn if infeasible |
| 8 | "Pause project X, resume Monday" | cancel remaining; new plan for Monday |
| 9 | Drag block on calendar | UI → `reschedule_plan` with cascade |
| 10 | "Cheapest finish path" | run multiple planner calls with `optimize='cheapest'` → tier-3 preferred; return best |
| 11 | "Fastest finish path" | `optimize='fastest'` → tier-1 preferred, `pack_mode='pack-forward'`; parallelism where MAX_CONCURRENT allows |
| 12 | "Every Monday 9am, do a health check" | existing cron via `schedule_job` with `schedule_type='recurring'` |
| 13 | "Only run build tasks between 9am-6pm" | project-level `working_hours` saved; planner respects |

## 11. `recurring` + `plan_id` interaction

Recurring jobs keep existing semantics. If a recurring job generates future runs, each run is a fresh row (no plan_id). Plans are one-shot scheduled sequences. No intention to support "recurring plans" in Phase E.

## 12. Acceptance checks

Phase E §09 is done when:

1. "Start project X at 12pm" produces 4+ task-scoped calendar blocks back-to-back with 15-min rounding.
2. "Plan over 6 hours" warns correctly when tasks exceed window.
3. Deadline prompt warns on infeasibility with a specific shortfall.
4. Overnight-safe prompt respects `MAX_CONCURRENT=2` and doesn't stack more than 2 in parallel.
5. Credits-reset prompt picks the correct reset time from `credits_snapshots`.
6. Cascade shift works when a block overruns its estimate by >SLOT_MIN.
7. CEO drag on calendar cascades remaining plan blocks.
8. Feasibility check is read-only; no work_queue rows created.
9. Plan-ribbon UI highlights all blocks in a plan on selection.

## 13. Resolved decisions

- **`plan_id` is a TEXT uuid, not a foreign key** — avoid adding a `plans` table; one row is the plan.
- **Default `SLOT_MIN=15`, editable via `dex_settings`** — 15m matches the user's stated preference.
- **Pack mode is per-plan**, not global default — predictable per request.
- **Drag-to-cascade is opt-in (confirm dialog)** — prevents accidental shifting of long plans.
- **No recurring plans in Phase E** — recurring-job pattern already exists for simple cases.
- **`type='block'` for CEO-blocked ranges** — treated as a scheduling exclusion zone by the planner.

_Last updated: 2026-04-17_
