# 10k — Canvas: Plan Tab + History Tab

---

## Plan Tab

### 1. Component

**File:** `src/features/dex/components/PlanTab.tsx`

### 2. Data source

Reads the latest `dex_messages` row where `plan_json IS NOT NULL` for the active session. Query:

```sql
SELECT * FROM dex_messages
WHERE session_id = ? AND plan_json IS NOT NULL
ORDER BY created_at DESC LIMIT 1
```

Via `GET /api/dex/sessions/:id/messages?has_plan=true&limit=1`.

### 3. Plan shape

```ts
interface DexPlan {
  title: string
  description: string
  steps: DexPlanStep[]
  status: 'pending' | 'approved' | 'rejected' | 'partial'
  created_at: string
}

interface DexPlanStep {
  tool: string
  input: Record<string, unknown>
  description: string
  status: 'pending' | 'executed' | 'failed' | 'skipped'
}
```

### 4. Rendering

When a pending plan exists:

```
┌─ Plan: "{title}" ─────────── {time ago} ─┐
│ {description}                             │
│                                           │
│ ☐ Step 1: Create task "auth module"       │
│ ☐ Step 2: Create task "API endpoints"     │
│ ☐ Step 3: Set gate to "build"             │
│ ...                                       │
│                                           │
│ [Approve All]  [Reject]  [Cherry-pick ▾]  │
└───────────────────────────────────────────┘
```

- Each step is a checkbox row showing the tool name and human-readable description
- Cherry-pick: select individual steps to approve (others are skipped)
- Approve: executes each step as a toolbelt `invoke` call in order, updating step status live
- Reject: marks plan as rejected, sends rejection message to Dex

When approved, steps show green checkmark / red X as they execute. Failed steps don't block subsequent steps (best-effort).

### 5. Empty state

```
No plan pending.
Last applied plan: "{title}" — {time ago}  [View in History →]
```

Or if no plans ever: "No plans yet. Dex will propose plans when operating in supervised or autonomous mode."

### 6. History link

Completed plans appear in the History tab with their execution results.

---

## History Tab

### 1. Component

**File:** `src/features/dex/components/HistoryTab.tsx`

### 2. Data source

**Hook:** Calls `GET /api/dex/read/ledger` with filters for decision-type actions.

Filters applied: `actor IN ('dex', 'sub-agent:*')` + excludes read-only tool calls. This shows Dex's decision chain — what he decided to do and why — distinct from Activity (which shows all tool calls including reads).

### 3. Rendering

Timeline format, grouped by day:

```
─── Today ───────────────────────────
● 14:32  Dex advanced gate to "build" for Project A
         Reason: all spec tasks complete, QA passed
         [View ledger row →]

● 13:15  Dex dispatched Knox for "feature: auth"
         Tier: T1 (claude-code/opus), Duration: 14m, Cost: $0.08
         Result: completed, 3 tool calls issued
         [View transcript →]

● 11:00  Dex filed proposal "Add rate limiting"
         Source: automated scan, Severity: medium
         [View proposal →]

─── Yesterday ───────────────────────
...
```

Each entry is expandable for full input/output detail.

### 4. Revert UI

Each expanded History entry that has a `compensating_action` (spec 04 §4) shows a **[Revert]** button. Flow:

1. Click [Revert] → `ConfirmDialog` showing what will be undone (from `compensating_action` recipe)
2. On confirm → `POST /api/dex/invoke` with `{ tool: 'revert_action', input: { actionId }, ctx: { actor: 'ceo' } }`
3. Revert executes the compensating action (DB state rollback, git checkout, OS definition file-writeback per spec 04 §4)
4. Success: entry shows "Reverted" badge with link to the revert ledger row
5. Failure: error toast with reason

Entries that have already been reverted show "Reverted by {revert_action_id}" link instead of a Revert button. Entries with `compensating_action.type = 'none'` (no state to revert) hide the button.

### 5. Filters

```
[Agent ▾] [Time ▾]
```

Simpler than Activity — no project/status filters (History is always cross-project, decisions only).

### 6. Distinction from Activity

| | Activity Tab | History Tab |
|---|---|---|
| Scope | All tool calls (including reads) | Decisions only (mutations + spawns) |
| Grain | Individual tool call | Decision with context + reasoning |
| Includes | CEO actions too | Dex + sub-agent actions only |
| Purpose | "What happened?" | "Why did Dex do this?" |

_Last updated: 2026-04-16_
