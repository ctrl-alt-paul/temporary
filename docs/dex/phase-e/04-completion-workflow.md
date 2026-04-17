# Phase E §04 — Completion Workflow

**Status:** Draft (2026-04-17)
**Scope:** The structured plan-first / approve / execute / report flow that sits on top of Dex chat. Turns natural-language prompts ("complete project X", "start at 12pm") into a dry-run brief → CEO approval → orchestrated execution → stage-boundary standups → completion report. Uses `plan_json` on `dex_messages` (existing column) as the orchestrator's output surface.

---

## 1. The flow in one diagram

```
CEO prompt in chat
   ▼
Intent parse (Dex)
   ▼
Gather state (project, tasks, credits, budget, authority_rules)
   ▼
Build DraftPlan (per-task DecisionDraft from §03)
   ▼
Render dry-run brief to chat + plan_json on message
   ▼
CEO approves / redirects / cancels (inline buttons)
   ▼
Materialise plan → work_queue rows (with plan_id) OR immediate dispatch
   ▼
Execute
   ├── per-task: decision record written, engine/model persisted
   ├── at stage boundary: standup posted
   └── on completion: project report posted
```

Each arrow is a named step with an audit row. No step is silent.

## 2. Intent parsing

### 2.1 Supported intents (acceptance prompts §00 §3)

Dex's intent layer maps prompts to structured intents. Implementation: a small classifier prompt inside the Dex reply that produces JSON, **or** a rule-based matcher first with LLM fallback. Recommend hybrid: rule matcher for the common 30 prompts, LLM fallback for variations.

| Intent | Example prompt | Parameters |
|---|---|---|
| `complete_project` | "Complete project X" | project_id |
| `complete_stage` | "Finish current stage of X" | project_id, stage |
| `start_at_time` | "Start project X at 12pm today" | project_id, start_at |
| `plan_over_window` | "Plan project X over 6 hours from 12pm" | project_id, start_at, window_hours |
| `feasibility_check` | "Can we finish X with current credits?" | project_id |
| `cheapest_plan` / `fastest_plan` / `tradeoff_plan` | — | project_id, optimize |
| `deadline_plan` | "Finish X by Friday 5pm" | project_id, deadline |
| `pin_engine` | "Use cursor + composer-2 for X" | project_id, engine, model, scope |
| `review_project` | "Review project X" | project_id |
| `audit_ps` | "Audit PS for issues" | — |
| `research` | "Research Y" | topic |
| `validate_proposal` | "Validate proposal Z with Sonnet" | proposal_id, provider, model |
| `pause` / `resume` / `cancel` | — | project_id or plan_id |
| `what_is_blocking` | "What's stopping X?" | project_id |
| `overnight_safe` | "Queue safe overnight work" | — |

### 2.2 Ambiguity handling

If intent is ambiguous (scope of pin, exact time, which project), Dex asks one short clarifying question rather than guessing. Never more than one clarification round.

### 2.3 Intent record

Written to `dex_messages.meta_json` on the CEO message:
```json
{ "intent": "plan_over_window", "params": { "project_id": "...", "start_at": "2026-04-17T12:00:00+10:00", "window_hours": 6 } }
```

Used for replay, debugging, and guide-prompt tuning.

## 3. DraftPlan

### 3.1 Shape

```ts
type DraftPlan = {
  id: string                     // uuid, used later as plan_id on work_queue
  kind: 'completion' | 'stage' | 'scheduled' | 'review' | 'research' | 'validation'
  project_id: string | null
  intent: { intent: string, params: object }
  tasks: Array<{
    task_id: string
    title: string
    decision: DecisionDraft        // from §03
    estimated_duration_min: number
    estimated_cost_usd: number
    scheduled_at: string | null    // set for calendar plans (§09)
    block_end: string | null
  }>
  aggregates: {
    total_cost_usd: number
    total_duration_min: number
    worst_case_duration_min: number  // accounts for estimated retries
    budget_pct_after: number
    credits_required_by_provider: Record<string, number>
    tier_distribution: { 1: number, 2: number, 3: number }
  }
  risks: string[]                  // bullet strings: "Task 3 at tier floor; no room to downgrade"
  options: Array<{
    label: string                  // "Approve and begin", "Hold for my go", "Cheapest path", ...
    action: 'approve_execute' | 'approve_hold' | 'propose_cheapest' | 'propose_fastest' | 'cancel'
  }>
  created_at: string
}
```

### 3.2 Rendering to chat

Dex posts a markdown message with `plan_json` attached. Template:

```
## Plan: <kind>  <project name>
<intent summary, 1 line>

**Tasks** (<n>, est <total_duration> min, $<total_cost>):
1. [<agent>] <title> — tier <n>, $<cost>, <duration>m <floor-flag>
2. ...

**Budget after**: <pct>%  **Credits pressure**: <provider: pct, ...>

**Risks**:
- <risk bullet>
- ...

**Options**: [Approve and begin] [Hold for my go] [Cheapest path] [Cancel]
```

Buttons trigger `POST /api/dex/plans/:id/decide` with `{action, notes?}`.

### 3.3 Storage

`dex_messages.plan_json` gets the full `DraftPlan` on the Dex-authored message. Plan tab reads it (existing code at `sessionService.js:158`).

No new table — `DraftPlan` is ephemeral until materialised.

## 4. CEO decision point

### 4.1 Options

| Option | Action |
|---|---|
| **Approve and begin** | Materialise plan into work_queue rows; immediately dispatch first task |
| **Approve and hold for my go** | Materialise plan into work_queue rows with status=`scheduled` / future `scheduled_at`; CEO presses "Run now" later |
| **Propose cheapest path** | Re-run Dex with `optimize='cheapest'`; new plan posted |
| **Propose fastest path** | Re-run with `optimize='fastest'` |
| **Propose tradeoff comparison** | Three plans side-by-side |
| **Cancel** | Plan discarded; logged |

### 4.2 Implicit vetoes in the brief

If any task in the plan has a pre-computed veto (e.g., pinned engine breaches floor), the brief surfaces it inline and offers the three-option resolution (§01 §3.4) at plan-approval time rather than mid-run.

### 4.3 CEO redirecting via chat

CEO can also reply in text: "Skip task 3" / "Use tier-1 for task 2" / "Run only the design tasks". Dex re-renders a new plan. No free-form edit of the stored plan; always a fresh draft.

## 5. Materialisation

On `approve_execute` or `approve_hold`:

1. Create `work_queue` rows with `plan_id = DraftPlan.id`, `plan_sequence = i`, and per-task `scheduled_at`, `estimated_duration_min`, `model_override`, `engine_override`, `budget_cap_usd` (if provided).
2. For immediate execution: set first row `status='queued'`, others `status='scheduled'`.
3. For hold mode: all rows `status='scheduled'` with `scheduled_at` set; scheduler will pick them up.
4. Write audit entry `PLAN_MATERIALISED` referencing `plan_id`.
5. Notify on materialisation: app + chat. No Telegram (not actionable; just informational).

## 6. Stage-boundary standups

After every gate approval (§08 fixes the current bugs around gate advancement), Dex posts a short standup to chat:

```
## Stage standup — build complete → test
- Shipped: 3 tasks (Scaffold, Feature loop, Polish)
- Cost: $0.38 (est $0.42)  ✓
- Risks flagged: none
- Next: Run full gameplay QA (Rift, tier-3, est 10 min, $0.04)
```

Format is fixed; Dex fills fields from audit_log + decision records for that stage. No LLM prose synthesis — just templated.

Notification: severity `info`, channels `app+chat`. Not Telegram (already chat-surfaced).

## 7. Completion report

Triggered when a project enters `maintain` stage (gate `launch → maintain` approved).

Single long message in chat + a markdown artifact written to `docs/reports/completion-<timestamp>.md` in the project directory.

### 7.1 Content

```
# Project X — Completion Report
Built <start> → <end>, spanning <N> days / <M> working hours of agent time.

## Summary
- Stages completed: spec, design, build, test, launch (5/5)
- Tasks completed: <n> (manual: <a>, orchestrated: <b>)
- Total cost: $<total> (est $<est>, delta <pct>%)

## Decisions
- Engine distribution: openclaw <a>, claude-code <b>, cursor <c>, codex <d>
- Tier distribution: tier-1 <a>, tier-2 <b>, tier-3 <c>
- Quality-floor vetoes: <n> (of which <m> were CEO-overridden)
- CEO-pinned overrides: <n>

## Per-task roll-up
| Task | Agent | Engine/Model | Tier | Cost | Duration | Notes |
| ...  | ...   | ...          | ...  | $x   | Ym       | ...   |

## Risks & follow-ups
- <any open proposal, issue, or deferred action>

## Artefacts
- Repo: <path>
- Published URL: <here.now URL>
- Docs: INDEX, spec, architecture, design, QA reports
```

### 7.2 Delivery

- Chat message with the summary inline.
- Telegram: one-liner + link to the report artefact ("Gloworm 2.0 complete — $X over Y days. Report: <link>").
- Saved to project as `docs/reports/completion-<timestamp>.md`.
- `notifications` row with `event_type='project.completed'`.

## 8. Resume / pause semantics

### 8.1 Pause

CEO says "pause project X" → Dex:
1. Cancels any `queued` work_queue rows for the project.
2. Sets `scheduled` rows to `paused`.
3. Running tasks continue to completion; no new dispatch.
4. Audit: `PROJECT_PAUSED` + reason.
5. Confirmation in chat.

### 8.2 Resume

CEO says "resume project X" → Dex:
1. Flips `paused` rows back to `scheduled` with updated `scheduled_at` (shift by pause duration or to "now" if overdue).
2. Re-runs tier resolver in live mode — resolves any drift since pause.
3. If plan-level budget/credits have shifted dramatically, Dex posts a fresh brief before resuming.
4. Audit: `PROJECT_RESUMED` + any re-plan.

### 8.3 Cancel

CEO says "cancel plan X" → all remaining `plan_id` rows → `cancelled`. No auto-restart.

## 9. Feasibility-check prompts (non-mutating)

For prompts like "Can we finish X with credits?" — Dex runs the full DraftPlan flow but **does NOT offer Approve options**. Output:

```
## Feasibility: Project X
Tasks remaining: 4
Est cost: $0.62  Est duration: 1h 15m
Credits: Claude 78%, Cursor 100%, Codex 42%  → OK
Budget: 34% used  → OK

**Verdict: Feasible with current credits and budget.**
Recommend: start anytime. Cheapest slot: today 9pm (credits reset overlap).
```

Plan is NOT materialised; message has `plan_json` with `kind='feasibility'` for later inspection.

## 10. Intent → API surface

New endpoints (internal, rate-limited):

- `POST /api/dex/plans` — create a DraftPlan (body: intent + params). Returns DraftPlan JSON.
- `POST /api/dex/plans/:id/decide` — CEO decision. Body: `{action, notes?}`. Returns materialised `plan_id` or updated DraftPlan.
- `GET /api/dex/plans/:id` — fetch DraftPlan (read-only).

## 11. Interactions with other phase docs

- **§01 authority_rules** checked on each task materialisation (some tasks may need escalation before queueing).
- **§03 tier resolution** runs per-task; renders `DecisionDraft` into plan.
- **§05 notifications** event types: `plan.proposed`, `plan.approved`, `plan.rejected`, `plan.materialised`, `stage.standup`, `project.completed`.
- **§09 calendar** supplies scheduled_at + block_end math for `plan_over_window`, `deadline_plan`, `overnight_safe`.
- **§10 proposals** same pattern: plan → approve → materialise, but materialisation = `create_proposal` instead of work_queue rows.

## 12. Acceptance checks

Phase E §04 is done when:

1. All 30 acceptance prompts from §00 produce a coherent DraftPlan or feasibility answer.
2. `plan_json` column populated on Dex messages for plans; Plan tab renders it.
3. CEO can approve/reject via inline buttons; audit rows written.
4. Materialisation creates work_queue rows with correct `plan_id` and sequencing.
5. Stage-boundary standups fire on every gate approval; not fired on direct advance without gate.
6. Completion report generates and is saved to disk + chat + Telegram one-liner.
7. Pause / resume / cancel semantics work on active plans.
8. Feasibility prompts produce read-only answers with no side effects.

## 13. Resolved decisions

- **Plan tab stores the DraftPlan on the Dex message** — no new table.
- **Stage standups are templated, not LLM-synthesised** — predictability and cost.
- **Completion report is both chat message and disk artefact** — CEO convenience + project archive.
- **Feasibility is a first-class plan kind** — same code path, no mutation.
- **Max one clarification round on ambiguous intent** — beyond that, Dex commits to a default and notes it.

_Last updated: 2026-04-17_
