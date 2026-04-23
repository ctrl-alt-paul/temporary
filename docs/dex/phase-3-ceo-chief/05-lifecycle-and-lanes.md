# 05 — Project lifecycle + two lanes

Every project has **two lanes** of work running concurrently. The pipeline lane handles linear first-build progression. The reactive lane handles independent post-plan work items.

## Pipeline lane

**Purpose.** Drive a project from idea → launched software through stages. The traditional PS lifecycle.

**Stages.**
```
spec → design → build → test → launch → maintain → grow
```

**Rules.**

- **Predecessor rule.** A task B in a plan cannot start until its `depends_on_job_id` predecessor (task A) is `tasks.status='done'`. Implemented today in `scheduler/planGate.js`.
- **Stage gate rule.** A task at stage X cannot dispatch if `project.stage > X`, except QA-fix tasks with `qa_fix_of` marker (L5 behaviour).
- **Stage advance.** When all tasks at stage X are `done`, the gate becomes available. Gate approval (manual or authority-auto) advances `project.stage` to next. Side-effects (`afterStageAdvance`) fire: standups, reports, auto-created tasks.

**Typical flow for first-build.**

1. CEO brief → spec task runs → produces task plan → `propose_plan` → CEO approves → plan materialises.
2. Scheduler dispatches spec task. Completes. Gate advances spec → design.
3. Design-stage tasks run in plan order. Complete. Gate advances design → build.
4. Build tasks run. QA (test stage) reviews. Launch + publish. Advances to maintain.

**The pipeline lane doesn't disappear.** For first-build, it's the backbone. Complex projects benefit from structured progression.

## Reactive lane

**Purpose.** Handle independent work items that don't fit the linear pipeline. Runs alongside the pipeline lane.

**Rules.**

- **No predecessor gate.** Reactive tasks don't depend on plan sequence.
- **No stage gate.** Reactive tasks ignore `project.stage`. They dispatch when resourced, regardless of stage position.
- **Priority + budget scheduling.** Order is determined by priority + age + budget headroom, not predecessor chains.
- **Marker.** `tasks.execution_mode = 'reactive'` column distinguishes reactive tasks from pipeline tasks. Scheduler's `planGate` skips gating checks for reactive-mode tasks.

**Sources — where reactive tasks come from.**

1. **Review findings** — mid-pipeline or post-pipeline reviews file reactive tasks for fixes.
2. **Approved proposals** — a proposal approved in the CEO Inbox converts to one or more reactive tasks.
3. **Failed task fixes** — after `investigate_failure` + `propose_fix` + CEO approval, the fix is a reactive task.
4. **CEO change-requests** — "change my mind" mid-project via change-proposal → approved → reactive tasks.
5. **Asset generation** — L13 logo / banner / sprite tasks are usually reactive.
6. **Audit_ps findings** — Dex's self-audit proposals → approved → reactive tasks on the meta-project.
7. **Post-launch bug fixes** — projects in maintain/grow exclusively use the reactive lane.
8. **Gate-advance auto-creates** — README at launch, wireframe at design (today hardcoded, L10 makes them reactive-materialised).

**Visual treatment on Project Detail page.**

Overview tab shows both lanes side-by-side:

- Left half (or top row): **Pipeline lane** — stage ladder with tasks at each stage, current running task highlighted, predecessor chains visible.
- Right half (or bottom row): **Reactive queue** — Kanban-style column list: `Queued / Running / Paused / Done`. Each card shows task + source (review / proposal / fix / CEO-request) + age + priority.

Maintain-stage projects hide the pipeline lane entirely; reactive queue takes the full width.

## Orphan materialisation (L10) is the glue

Every task — pipeline or reactive — goes through the same materialisation flow:

1. Task created in `tasks` table (by any path: plan, gate-advance auto-create, CEO chat, review, proposal approval, etc.).
2. L10 orphan detector (on the heartbeat reconcile tick) detects tasks without work_queue rows.
3. Depending on autonomy mode:
   - `manual` → notifies CEO; CEO approves materialisation.
   - `supervised` → Dex proposes a replan; CEO approves.
   - `autonomous` / `continuous` → Dex auto-replans (Tier 2 announce + undo for reactive tasks; Tier 1 silent for pipeline tasks within an approved plan).
4. Replan creates work_queue rows. Scheduler picks them up.

**Why this matters.** Today's scheduler only sees work_queue rows. L10 decouples "task exists" from "task materialised," which means any code path can create tasks without knowing about work_queue.

## Pattern: failed-task investigation

**Trigger.** A task exhausts its retry budget. Phase 3b's `markFailed` cascade pauses downstream. `PLAN_CHAIN_PAUSED` fires. CEO sees it in Inbox (Paused pill).

**Flow.**

1. CEO clicks the paused-chain row in Inbox → opens Dex HQ scope=project with the failed task as active context.
2. Dex auto-runs `investigate_failure(task_id)` on entry: pulls error, attempt history, audit rows, specialist transcript, deliverable drafts.
3. Dex presents diagnostic summary in chat.
4. CEO directs investigation: "check the engine prompt," "look at the deliverable schema," "try a different specialist."
5. Dex runs tools to dig (`search_codebase`, `get_specialist_prompt`, `read_deliverable_draft`, `compare_similar_failures`).
6. Dex forms a hypothesis. Proposes a fix (Tier 3):
   - Retry as-is (if hypothesis: transient failure)
   - Retry with alternative engine/model (if hypothesis: engine-specific)
   - Modify task spec (if hypothesis: task prompt issue)
   - Update playbook (if hypothesis: systemic playbook gap — adds a reactive task in the meta-project for PS self-fix)
   - Skip + file proposal for later (if hypothesis: environmental dependency)
7. CEO approves chosen fix.
8. Execution: fix applied, task re-dispatched (Phase 3b tools handle the re-queueing), chain unpauses.
9. Conversation archived in Decision Stream with rationale + outcome.

**Key insight.** Failed-task investigation is NOT a new scope. It's scope=project with a task loaded as focused context. The `investigate_failure` tool loads the context; the existing Phase 3b tools execute fixes. The only new piece is the proposing of a systemic fix when the investigation reveals a playbook or specialist-prompt issue.

## Pattern: CEO changes mind mid-project

**Trigger.** CEO enters scope=project and says "actually, I want X instead of Y."

**Flow.**

1. Dex clarifies via conversation: scope of change, acceptance criteria, priority.
2. Dex runs `analyse_change_impact(project_id, description)`:
   - Which current tasks are affected (need cancel / modify).
   - Which stages re-run (if any).
   - What new tasks are needed.
   - What's already shipped + cannot be un-shipped.
   - Rough effort estimate + cost projection.
3. Dex presents impact analysis in chat canvas.
4. Dex generates a **change-proposal** — new proposal kind: `change_request`. Filled with the L11 template sections, with the impact analysis as research.
5. Proposal appears in CEO Inbox (Proposals pill).
6. CEO reviews in scope=proposal. Can:
   - Approve → proposal executes.
   - Refine via conversation → Dex updates the proposal.
   - Reject → no change happens.
7. On approval, Dex:
   - Cancels affected tasks (Tier 2 or 3 depending on whether they're running).
   - Modifies task specs where appropriate.
   - Adds new reactive tasks for the new work.
   - Optionally triggers stage rollback if CEO specified (rare).
8. Orphan materialisation picks up new tasks → scheduled → dispatched.
9. CEO gets a notification when the change is in-flight.

**Why this works.** It composes cleanly from existing primitives:
- Conversation in scope=project (no new surface).
- Proposal system handles the decision artifact (new kind, not new system).
- Reactive lane handles the new tasks.
- Tier 3 gates the execution.
- Orphan materialisation connects proposal approval → work.

No new architectural primitives needed.

## Pattern: new project from idea

**Trigger.** CEO opens scope=idea (either new idea created in Dex HQ, or idea generated from global Discover scan).

**Flow.**

1. CEO + Dex converse in scope=idea. Canvas populates with ideas-lab schema (problem / user / current alternatives / solution / metric).
2. Dex optionally runs `validate_idea` for market research.
3. When idea is ready: CEO says "turn this into a project" OR approves graduation.
4. Dex calls `graduate_to_project(idea_id, name, path, initial_brief)`:
   - Creates new project row.
   - Migrates selected memory + canvas content to project scope.
   - Initialises a spec task at spec stage.
5. Scope switches to scope=project (new project_id). scope=idea thread remains accessible (archived).
6. CEO + Dex continue in scope=project. Spec task runs. Project flows into pipeline lane.

## Project lifecycle stages — final behaviour

| Stage | Pipeline lane | Reactive lane |
|---|---|---|
| spec | Active (spec task) | Inactive (usually) |
| design | Active (design tasks) | Can accept reviews / feature-adds |
| build | Active (build tasks) | Can accept reviews / feature-adds / bug-fixes |
| test | Active (test + QA tasks) | Can accept fix tasks from QA routing |
| launch | Active (publish + README tasks) | Can accept asset-gen tasks, pre-launch fixes |
| **maintain** | **Inactive** | Primary activity surface — reviews, features, bug-fixes |
| **grow** | **Inactive** | Same as maintain, focused on growth experiments |

**Post-launch dominance.** Maintain + grow are reactive-lane-only. Most of a project's life is spent here. The UI reflects this by dedicating the full Overview width to the reactive queue when stage >= maintain.
