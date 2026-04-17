# Phase E §02 — Manual vs Orchestrated

**Status:** Draft (2026-04-17)
**Scope:** Defines the two distinct execution flows in PS — CEO-at-the-wheel (manual) vs. Dex-orchestrated — and how a single codepath serves both via a `mode` parameter. Locks down that manual runs strictly follow stage settings (CEO intent) and orchestrated runs go through multi-signal resolution (Dex judgment).

---

## 1. Why two flows

A real CEO does both: sometimes they press the button themselves, sometimes they delegate to a COO. The system must honor both without blurring them.

| Flow | Caller | Source of engine/model decision | Authority |
|---|---|---|---|
| **Manual** | CEO via project-details page "Run task"/"Start pipeline" buttons | Strictly: stage settings → project default → fallback | CEO (explicit) |
| **Orchestrated** | Dex responding to a CEO chat prompt like "complete project X" or "start at 12pm" | Multi-signal tier resolution (see §03), including specialist judgment | Dex (delegated), with CEO able to override via chat |

The failure mode Phase E fixes: today these flows share code paths that silently slip in Dex judgment even when CEO is the caller. Project-details "Run" should be predictable; it isn't.

## 2. Manual flow contract

### 2.1 What "manual" means

Manual runs are triggered from:
- Project detail page buttons: **Run task**, **Start pipeline**, **Resume pipeline**, **Send back stage**, **Approve gate**
- Calendar page: **Run now** on a scheduled job, drag-to-reschedule a single job
- Tasks list: **Run selected**

If the caller is a button pressed by CEO, `mode='manual'`. No Dex, no specialist judgment, no budget veto beyond the hard stop (budget gate at 95%), no quality-floor veto.

### 2.2 Engine/model resolution (manual)

Strict cascade, short-circuits at first match:

```
task.engine_override (if set)
  → project_stage_settings[task.stage].engine_override (if set)
    → projects.build_engine (if set, not 'auto')
      → 'openclaw' (fallback)
```

Same for model:

```
task.model_override
  → project_stage_settings[task.stage].model_override
    → projects.build_model (if set)
      → provider default for resolved engine
```

No alternatives considered. No specialist consult. No credits forecast. If the CEO has set stage to `engine=cursor, model=composer-2`, the task runs on cursor/composer-2 or fails the run.

### 2.3 What still applies in manual mode

Non-negotiable (safety & correctness):

- **Budget hard stop**: `budget_stop_pct` (95%) halts; CEO must explicitly raise cap.
- **Credits hard stop**: if provider for resolved engine has 0 credits, run fails with a clear error ("Cursor credits exhausted — either top up or change stage engine").
- **Coding-standards validator** (post-run, per §06): fails deliverable objectively on LOC/monolith/no-any.
- **Danger-zone gate**: unchanged; manual mode = `{allowed: true, reason: 'manual_mode'}` per existing dangerZoneGate.js.
- **Decision record**: still written, but with `decided_by='ceo_manual'`, `scope='manual'`, `signals_considered=['stage_setting']`.

### 2.4 What does NOT apply in manual mode

Explicit cuts — stage settings are authoritative:

- No quality-floor veto (§01 §3). CEO knows what they're asking for.
- No multi-signal tier resolution (§03).
- No credits-aware tier downgrade.
- No Dex dry-run brief (§04). CEO pressed the button; no approval dance.
- No specialist judgment. The resolved engine/model is the resolved engine/model.
- No auto-upgrade on prior failure. Failure is reported; retry is CEO's call.

### 2.5 UI guarantees

The project detail page must expose the resolved engine/model **before** the run starts, so CEO sees what will happen:

- **Run task** button tooltip / confirm modal: *"Will run on **cursor / composer-2** (from stage:build override). OK to proceed?"*
- **Start pipeline** button: preview list of tasks + their resolved engine/model per task in a modal.
- If no stage setting is present for a stage, show the cascade outcome and offer a shortcut to set one: *"No stage override for 'build'. Will fall back to project default (openclaw). [Set stage override →]"*

### 2.6 Stage settings as CEO intent (the canonical surface)

Because the project detail page does not yet allow per-task engine/model editing in the UI, the **stage settings dialog is the CEO's expressive surface**. It must support:

- Engine per stage (select).
- Model per stage (select, filtered by engine).
- `min_tier_override` per stage (new in §01).
- `approval_mode` (unchanged).
- `wireframe_mode` (unchanged).
- `qa_bug_routing` (unchanged).

Per-task override lives on `tasks.engine_override` / `tasks.model_override` — accessible via task edit dialog; not yet prominent in the UI (Phase 2 polish).

## 3. Orchestrated flow contract

### 3.1 What "orchestrated" means

Orchestrated runs originate from:
- Dex HQ chat prompts (any of the 30 acceptance prompts in §00)
- Dex proactive behaviour (monitor-fired runs, heartbeat recovery, scheduled jobs created by Dex)
- Sub-agent initiated runs (rare; e.g., a specialist spawning a followup task)

`mode='orchestrated'` in these cases. Dex judgment, specialist tier selection, credits forecasts, quality-floor vetoes, and CEO-approval gates all apply.

### 3.2 Engine/model resolution (orchestrated) — deferred to §03

See `03-tier-resolution.md` for the full multi-signal function. This doc just pins the contract: **orchestrated runs never slip into manual shortcuts**.

### 3.3 CEO-pinned overrides inside orchestrated mode

CEO can still pin engine/model inside a Dex-orchestrated run via natural language: *"use cursor + composer-2 only"*. This is distinct from manual mode because:

- CEO is still asking Dex to plan/orchestrate; they're constraining the toolbox, not the decisioning.
- Specialist still checks `pinned_override` against each task's `min_viable_tier` and fires a veto if the pin breaches floors.
- Decision record carries `scope='pinned_run_only'` and `pinned_override={engine, model}` (per §01 §4.2).

Pinning scopes (Dex disambiguates or asks):

| Phrase cue | Scope | Persistence |
|---|---|---|
| "for this run" / "just now" | `pinned_run_only` | Ephemeral; lives in plan JSON + decision record only |
| "for the remaining tasks" / "on this project going forward" | `remaining_tasks` | Writes `engine_override` / `model_override` on queued tasks |
| "make this the default" / "always" | `project_default` | Writes to `projects.build_engine` + `build_model` + stage overrides as applicable |

Default when ambiguous: `remaining_tasks`. Dex confirms in the dry-run brief before acting.

## 4. One codepath, two modes

To avoid duplication and drift, the task runner accepts a `mode` parameter; the branching happens in one place.

### 4.1 Signature

The existing public entrypoint is `runTask(taskId, options = {})` at `server/services/taskRunnerService.js:268`. Phase E extends its `options` rather than replacing it:

```js
// server/services/taskRunnerService.js
export async function runTask(taskId, options = {}) {
  const mode = options.mode || 'manual'        // 'manual' | 'orchestrated'
  const caller = options.caller || 'ceo'       // 'ceo' | 'dex' | 'specialist:<name>' | 'monitor:<id>' | 'scheduler'
  const pinnedOverride = options.pinned_override || null  // for orchestrated + CEO pin
  // ...existing body calls executeTask (private helper at line 336)
}
```

`executeTask` remains the private helper; the public surface is `runTask`. All callers migrate via `runTask`.

### 4.2 Branch: resolution

```
resolveEngine(task, project, { mode, pinnedOverride })
  ├─ mode='manual'       → resolveManual(task, project)            // §2.2 strict cascade
  └─ mode='orchestrated' → resolveOrchestrated(task, project, pin) // §03 multi-signal
```

### 4.3 Branch: quality-floor veto

- `mode='manual'` → veto SKIPPED. Decision record notes `quality_floor_checked=false`.
- `mode='orchestrated'` → veto RUN. Decision record captures full evaluation.

### 4.4 Branch: decision record signals

- `mode='manual'` → `signals_considered=['stage_setting']`, `decided_by='ceo_manual'`.
- `mode='orchestrated'` → `signals_considered=[full list]`, `decided_by='dex'` or `'specialist:X'`.

### 4.5 Branch: dry-run brief

- `mode='manual'` → never produced.
- `mode='orchestrated'` → required before any work (unless CEO is resuming an already-approved plan).

### 4.6 Callers' responsibility

| Entry point | Call | Default mode |
|---|---|---|
| `POST /api/tasks/:id/run` (project detail button) | `runTask(id, {mode: 'manual', caller: 'ceo'})` | manual |
| `POST /api/pipeline/:id/start` (project detail button) | pipeline orchestrator → each task: `runTask(id, {mode: 'manual', caller: 'ceo'})` | manual |
| `dex.run_task` tool | `runTask(id, {mode: 'orchestrated', caller: 'dex'})` | orchestrated |
| `dex.start_pipeline` tool | `runTask(id, {mode: 'orchestrated', caller: 'dex'})` | orchestrated |
| Scheduler tick firing a scheduled pipeline | depends on `work_queue.created_by`: `'ceo'` → manual, `'dex'` → orchestrated | derived |
| Heartbeat auto-approve / auto-retry | `runTask(id, {mode: 'orchestrated', caller: 'monitor:<id>'})` | orchestrated |

The `caller` identity is always logged. Calendar chip / activity feed / decision record can all render it.

## 5. API additions

Minimal, non-breaking:

- `GET /api/tasks/:id/resolved-engine` → returns `{engine, model, source_chain: ['task_override', 'stage_setting', ...]}` for UI previewing in manual flow.
- `GET /api/projects/:id/pipeline-preview` → returns `[{task_id, title, engine, model, source}]` for pipeline-start confirm modal.
- `POST /api/tasks/:id/run` body gains optional `{mode}` (defaults to `manual`); explicit `mode='orchestrated'` requires Dex-authenticated call (internal only).

## 6. Flows (worked examples)

### 6.1 CEO clicks "Run task" on a Gloworm task

```
POST /api/tasks/<id>/run
  └─► runTask(id, {mode: 'manual', caller: 'ceo'})
      └─► resolveManual() reads stage settings → returns {engine:'openclaw', model:'main'}
          └─► decision record written: decided_by=ceo_manual, scope=manual, signals=['stage_setting']
              └─► no veto, no brief, run starts
                  └─► completion: attempt row + engine_used persisted
```

### 6.2 CEO says "use cursor + composer-2 for the rest of project X" in chat

```
Dex parses intent → scope='remaining_tasks', pin={engine:'cursor', model:'composer-2'}
  └─► for each queued task: write engine_override='cursor', model_override='composer-2'
      └─► Dex produces dry-run brief covering remaining tasks
          └─► specialist per task checks pin against min_viable_tier
              ├─► task passes: included in plan
              └─► task fails: veto surfaced in brief, CEO chooses 3 options
                  └─► on CEO approve: runTask(...) with mode='orchestrated', caller='dex'
```

### 6.3 Scheduler fires a CEO-created scheduled job

```
work_queue row: type='pipeline', created_by='ceo', scheduled_at='2026-04-18T12:00:00Z'
  └─► Scheduler tick sees due job
      └─► Derived mode='manual' (because created_by='ceo')
          └─► pipeline runs per §2, strict stage settings
```

### 6.4 Scheduler fires a Dex-created scheduled job

```
work_queue row: type='pipeline', created_by='dex', plan_id='<id>', scheduled_at='...'
  └─► Scheduler tick sees due job
      └─► Derived mode='orchestrated' (because created_by='dex')
          └─► pipeline runs through multi-signal resolution; specialists active
```

## 7. Migration impact

No schema changes. Existing columns sufficient. One code change:

- `taskRunnerService.runTask` (public entrypoint, `server/services/taskRunnerService.js:268`) signature gains `options` with `mode` and `caller`.
- All callers audited and annotated (`grep 'runTask(' server/`); default preserved for backwards compat, but new callers should pass explicitly.

## 8. Acceptance checks

Phase E §02 is done when:

1. CEO clicking "Run task" in project detail triggers manual flow; decision record shows `decided_by=ceo_manual`.
2. CEO-prompted Dex runs via chat trigger orchestrated flow; decision records show `decided_by=dex` or `specialist:*`.
3. UI previews resolved engine/model before any manual run.
4. Pipeline preview modal shows per-task engine/model prior to start.
5. CEO pin phrases in chat resolve to one of three scopes with confirmation.
6. Scheduler correctly derives mode from `work_queue.created_by`.
7. No path silently skips or adds specialist judgment — audit all entry points.

## 9. Resolved decisions

- **Stage settings dialog is the CEO's expressive surface for manual mode** — per-task UI editing deferred.
- **Pipeline preview modal is required** — no silent pipeline starts.
- **Default pin scope is `remaining_tasks`** when ambiguous — Dex confirms.
- **Scheduler derives mode from `created_by`** — no new column needed.

_Last updated: 2026-04-17_
