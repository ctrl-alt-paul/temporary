# Phase E §08 — Monitor Hygiene

**Status:** Draft (2026-04-17)
**Scope:** Fix monitor-driven misbehaviours identified in the Gloworm 2.0 audit: the scaffold_project loop (129 fires at grow stage), the README auto-creation rule firing at wrong stages, gate validation ignoring target-stage queued tasks, and `dex_autonomy_mode` being a single boolean. Introduces per-role autonomy knobs and per-project autonomy overrides. Specs a reviewer sub-agent (deferred to Phase F unless trivial).

---

## 1. What broke in Gloworm 2.0

| Observed | Root cause | File |
|---|---|---|
| `scaffold_project` fired 129× at `grow` stage | No cooldown; no stage exclusion; grow legitimately has no tasks | `heartbeatService.js:383-410` |
| README auto-created in `test` and `maintain` stages | Hardcoded rule: `if (fromStage === 'build' OR 'launch')` | `gateService.js:236-252` |
| Test→launch gate approved while test-stage README task was still queued | `validateAdvancement` only checks current stage's done count | `gateService.js:111-172` |
| `dex_autonomy_mode='autonomous'` silently overrode `approval_mode='manual'` | Heartbeat auto-approves when mode autonomous/continuous, regardless of stage setting | `heartbeatService.js:238-255` |
| Deliverables auto-approved "Dex auto-approved" on a `manual` stage | Same as above | same |
| `TASK_STATUS_CHANGED` mislabel (handled in §05) | — | — |

## 2. Scaffold-loop fix

### 2.1 Cause (recap)

`repairBrokenProjects()` selects every active non-manual project, checks if its current stage has zero tasks and an approved brief, and if so invokes `scaffold_project`. At `grow` stage, tasks don't exist by design — so the condition stays true forever; the tool is invoked every reconcile tick (5 min).

### 2.2 Three fixes combined

1. **Exclude `grow` and `maintain` from scaffolding** — both are post-launch and don't need scaffold tasks.
2. **Exponential backoff per (project, stage)** — after a scaffold attempt, skip subsequent attempts for `min(2^attempts × 5min, 24h)`. Reset on actual human/CEO activity on the project.
3. **Persist attempt state** on `dex_monitors` row (or new small table `project_auto_scaffold_state`): `last_attempt_at`, `attempts_in_current_stage`. Cleared on stage change.

### 2.3 Code changes

```js
// heartbeatService.js repairBrokenProjects()
const EXCLUDED_STAGES = new Set(['grow', 'maintain'])
...
for (const proj of activeProjects) {
  if (EXCLUDED_STAGES.has(proj.stage)) continue
  const state = readScaffoldState(proj.id, proj.stage)
  if (state && withinBackoff(state)) continue
  // ... existing logic
  writeScaffoldState(proj.id, proj.stage, { last_attempt_at: now, attempts: state.attempts + 1 })
}
```

### 2.4 Observability

Every skip due to backoff writes a low-signal audit row (`event_type='SCAFFOLD_SKIPPED'`, severity: debug). Audit volume bounded; visible in Activity filter for debugging but does not notify.

## 3. README task creation fix

### 3.1 Current rule (broken)

```js
if (fromStage === 'build' || fromStage === 'launch') { create readme task in toStage }
```

### 3.2 Target rule

README belongs at **launch stage** (project is done; time to document). Fires once per project per launch entry.

```js
if (fromStage === 'test' && toStage === 'launch') {
  const existing = tasks.find(t => t.project_id === projectId && t.stage === 'launch' && t.task_type === 'readme')
  if (!existing) {
    createTaskViaService({
      project_id: projectId,
      department_id: 'engineering',
      title: 'Update README',
      description: 'Regenerate README.md to reflect shipped project.',
      stage: 'launch',
      priority: 'low',
      task_type: 'readme',
      sort_order: 999,
    })
  }
}
```

### 3.3 Idempotency

Guarded by the `existing` check — if a launch-stage readme already exists, do not create a second. Prevents duplicates even on repeated `approveAdvancement` calls.

### 3.4 Also: move it out of code into a registry

The `approveAdvancement` function should not contain hardcoded task-creation rules. Introduce `stage_entry_tasks` registry (seeded in `os_definitions` or a simple JS constant):

```js
const STAGE_ENTRY_TASKS = {
  'test→launch': [
    { department: 'engineering', task_type: 'readme', title: 'Update README', ... }
  ],
  // future rules added here without touching gateService.js
}
```

Function generalises to iterate this registry. Idempotency per (project, toStage, task_type) enforced.

## 4. Gate validation — target-stage check

### 4.1 Current (broken)

`validateAdvancement()` only checks current-stage task counts. Queued tasks in the target stage do not block advancement.

### 4.2 Fix

Extend the switch to also consider the target stage:

```js
export function validateAdvancement(projectId) {
  // ... existing current-stage checks ...
  
  // NEW: target stage must not have queued/pending/in_progress tasks
  // (except when target is the final stage, where it's expected empty)
  const nextStage = getNextStage(project.stage)
  if (nextStage && nextStage !== 'maintain' && nextStage !== 'grow') {
    const targetQueued = taskRepo.findStageTasks(projectId, nextStage)
      .filter(t => ['queued','in_progress','manual_in_progress','validating'].includes(t.status))
    if (targetQueued.length > 0) {
      return {
        ok: false,
        reason: `Target stage ${nextStage} has ${targetQueued.length} un-completed task(s). Complete them before advancing.`,
        nextStage,
        currentStage: project.stage,
        taskCount: targetQueued.length,
      }
    }
  }
  
  // NEW: all current-stage tasks must be BOTH done AND have approved deliverables
  const undoneOrUnapproved = currentStageTasks.filter(t => 
    t.status !== 'done' || !hasApprovedDeliverable(t.id)
  )
  if (undoneOrUnapproved.length > 0) {
    return {
      ok: false,
      reason: `${undoneOrUnapproved.length} task(s) not done or not approved.`,
      ...
    }
  }
}
```

### 4.3 Behavioural impact

- Gate can no longer advance while README (or any other) task sits queued in target.
- Gate can no longer advance when a task is `done` but deliverable is `pending_review`.
- Matches Paul's stated requirement: *"Dex should never progress to next stage until all tasks are completed AND approved."*

## 5. Per-role autonomy knobs

### 5.1 Problem

`projects.dex_autonomy_mode` is a single value (`manual | supervised | autonomous | continuous`). It applies to everything Dex does on the project — auto-approve deliverables, run pipelines, schedule work, file proposals. Too blunt.

### 5.2 Fix

New shape — `projects.autonomy_json` (migration 076) with three independent dimensions:

```json
{
  "overall": "supervised",
  "per_stage": {
    "spec": "autonomous",
    "design": "supervised",
    "build": "supervised",
    "test": "autonomous",
    "launch": "supervised",
    "maintain": "autonomous",
    "grow": "manual"
  },
  "per_role": {
    "rift": "autonomous",             // QA may auto-approve its own deliverables
    "stride": "supervised",           // engineering integration always requires CEO
    "knox": "autonomous",
    "nova": "supervised",
    "stitch": "autonomous",
    "echo": "supervised"
  },
  "per_action": {
    "approve_deliverable": "inherit",
    "schedule_job": "autonomous",
    "create_proposal": "autonomous",
    "approve_gate": "escalate",       // never auto
    "validate_proposal": "autonomous",
    "materialise_plan": "inherit"
  }
}
```

Resolution order (most-specific wins; fall-through when `inherit`):
```
per_action[action] → per_stage[task.stage] → per_role[task.role] → overall → legacy dex_autonomy_mode
```

`inherit` means fall through to the next level. `manual` at any level short-circuits (no auto).

Existing `dex_autonomy_mode` column kept for backcompat: if `autonomy_json` is null, fall back to single mode semantics.

Matches Paul's stated intent: *"per-stage autonomy (build = manual approval required; test = auto; launch = manual)"* — per-stage is a first-class dimension alongside per-role and per-action.

### 5.3 Integration with authority_rules (§01)

`authority_rules` still governs authority (who decides). `autonomy_json` governs *how much Dex can auto-do* on a specific project without asking. They work together:

- `autonomy_json.per_role.rift='autonomous'` means Dex can call `review_deliverable(decision='approve')` for Rift's tasks without a queued approval.
- `authority_rules[scope=project, action='approve_deliverable_when_stage_manual', resolution='block']` still blocks that — even if Rift is autonomous, the stage `approval_mode='manual'` overrides.

Authority rules win. Autonomy grants the power; authority decides if power should be used.

## 6. Fixing the `autonomous mode silently auto-approves` bug

### 6.1 Current behavior (broken)

`heartbeatService.js:238-255` auto-approves any `DELIVERABLE_CREATED` event when project mode is autonomous/continuous. Bypasses stage `approval_mode='manual'`.

### 6.2 Fix

```js
if (autonomyAllowsAction('approve_deliverable', project, task)) {
  const stageSetting = getStageApprovalMode(projectId, task.stage)
  if (stageSetting === 'manual') {
    // Stage setting forbids auto-approve — queue for CEO instead
    queueApproval({ kind: 'deliverable_review', task_id, deliverable_id })
    return
  }
  // Proceed with auto-approval
  await invokeForProject(projectId, mode, 'review_deliverable', {...})
}
```

`authority_rules` check is consulted first; if rule says `resolution='block'` for this action+project+stage combo, queue approval unconditionally.

## 7. Reviewer sub-agent (deferred)

Spec'd here; implementation deferred to Phase F unless trivially added.

### 7.1 Concept

For build-stage tasks, run a second agent (different model) as a **code reviewer** in parallel with Dex's auto-approval. Reviewer produces a short pass/flag report. If flagged, deliverable status becomes `pending_review` regardless of autonomy; CEO sees the reviewer's flags in the approvals queue.

### 7.2 Why deferred

- Requires a new `task_reviews` table or extending `task_deliverables`.
- Adds cost (~2× per build task).
- Needs spec for what constitutes a flag vs. a pass.
- Lower priority than the 6 other fixes in this doc.

### 7.3 Minimum stub (Phase E includes)

Add `task_deliverables.reviewer_model TEXT` and `reviewer_report TEXT` nullable columns (migration 076). UI exposes them if populated. Actual reviewer invocation: Phase F.

## 8. Monitor registry audit

Walk every existing entry in `dex_monitors` and tag with backoff/cooldown defaults:

| Monitor kind | Default cooldown | Max fires per day | Exclude stages |
|---|---|---|---|
| `time_budget` | N/A (time-bound) | once | — |
| `task_failure` | 5 min | 10 | — |
| `project_completion` | — | once | — |
| `credits_threshold` | 30 min | 8 | — |
| `auto_scaffold` | exp backoff | 4 | grow, maintain |
| `stale_approval` | 1 hour | 3 | — |

Shape enforced on monitor creation via validator in `toolRegistry/monitor.js`.

## 9. Migration touchpoints

- `076_dex_settings_phase_e.sql` — adds `autonomy_json` column on projects, `reviewer_model`/`reviewer_report` on task_deliverables, `paused_quality_floor` and `paused_credits` documented as valid task statuses.
- No breaking changes; all new columns nullable with sensible defaults.

## 10. Acceptance checks

Phase E §08 is done when:

1. A project in `grow` stage does not trigger `scaffold_project` repeatedly; attempts track backoff correctly.
2. README auto-create fires once per project at test→launch only; does not duplicate on repeated approvals; does not fire at build→test or launch→maintain.
3. Gate cannot advance while target stage has any queued/in-progress task.
4. Gate cannot advance while any current-stage task is `done` but deliverable is `pending_review`.
5. `autonomy_json.per_role` correctly scopes autonomy per specialist.
6. Heartbeat auto-approval respects stage `approval_mode='manual'`; queues CEO approval instead of auto-approving.
7. Monitor registry validated with backoff/cooldown constraints.
8. Reviewer stub columns exist; no actual reviewer invoked (Phase F).

## 11. Resolved decisions

- **`autonomy_json` is JSON blob** (not normalised) — rare edits, full replacement easier than per-row CRUD.
- **Authority rules win over autonomy** — two concepts kept distinct.
- **README belongs only at launch** — single stage-entry task, enforced by idempotency guard.
- **Reviewer sub-agent deferred** — columns added, invocation Phase F.
- **Exclude `grow` and `maintain` from auto-scaffold** — explicit blacklist, not implicit "no tasks = scaffold".

_Last updated: 2026-04-17_
