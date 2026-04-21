# The seven pills

Pill order (locked 2026-04-21): **General / Engine pins / QA / Notifications / Reports / Integrations / Danger zone.** Most-used first, integrations middle-right, destructive last.

Each pill uses `SettingRow` + `SettingSection` from `src/features/dex/settings/SettingRow.tsx` for field layout — same primitive used across every Dex Settings tab. Auto-save on change; status indicator lives in the panel footer.

---

## 1. General

**Purpose.** Identity + autonomy + execution policy + authority overrides.

### What this pill controls — plain English

- **Who drives the project** (CEO hand-on vs Dex auto-pilot)
- **When tasks time out + get retried** (if a task hangs or fails, how long to wait + how hard to retry)
- **How tasks get rescheduled** (when a scheduled slot is missed, how long to wait before the next try)
- **What Dex is allowed to do without asking CEO** (the 6 authority overrides — each one is a specific "can Dex do X by itself?" toggle)

### Plain-English glossary for each setting

- **Dex autonomy mode** — how much CEO oversight Dex needs:
  - `manual` = Dex asks CEO for every decision.
  - `supervised` = Dex proposes; CEO confirms major steps.
  - `autonomous` = Dex decides most things; CEO only sees exceptions.
  - `continuous` = Dex runs end-to-end; CEO sees summaries only.
- **Task timeout** — kill a task if it runs this long without finishing. Prevents a hung task from burning budget forever. Preset buttons (30m/1h/2h/4h/8h) are quick-sets; the number field is for custom values.
- **Auto-retry** — if a task fails (timeout, validation error, CLI error), try again this many times before giving up. Each retry is a full fresh attempt.
- **Reschedule buffer** — when a task's scheduled slot is in the past (missed a deadline), wait this many minutes before auto-retrying.
- **Max reschedule attempts** — after this many missed slots, pause the task and alert CEO (don't keep trying forever).
- **Scheduling slot** — how often (in minutes) the scheduler checks for work to dispatch. Smaller = more responsive, larger = less DB load.

### Authority overrides — what `auto` / `escalate` / `block` mean

Each of the six toggles controls whether Dex can take that action **for this project specifically**:
- **auto** = Dex does it without asking.
- **escalate** = Dex asks CEO before doing it (default for most).
- **block** = Dex is never allowed to do this action, even if authority is granted elsewhere.

The seed defaults come from the global authority rules; setting a project-scoped override replaces the global default for this project only.

### Fields → write target

| Field | Target | Endpoint | Ledgered? |
|---|---|---|---|
| Name | `projects.name` | `PATCH /api/pipeline/projects/:id` | No |
| Stage *(read-only)* | `projects.stage` | — | — |
| Status + archive toggle | `projects.status`, `projects.archived_at` | same `PATCH` | No |
| Dex autonomy mode (`manual` / `supervised` / `autonomous` / `continuous`) | `projects.dex_autonomy_mode` | `invokeTool('set_autonomy_mode')` | Yes (toolbelt) |
| Task timeout — toggle + minutes + preset buttons (30m / 1h / 2h / 4h / 8h) | `projects.timeout_enabled`, `projects.timeout_minutes` | `PUT /api/pipeline/projects/:id/execution-settings` | No |
| Auto-retry — toggle + max attempts | `projects.auto_retry_enabled`, `projects.auto_retry_max` | same endpoint | No |
| Reschedule buffer (min) | `projects.reschedule_buffer_min` | `updateProjectScheduling` (DexAuthorityService) | No |
| Max reschedule attempts | `projects.max_reschedule_attempts` | same | No |
| Scheduling slot (min) | `projects.scheduling_slot_min` | same | No |

### Authority overrides subsection

Lives under General per CEO decision 5. The **six CEO-governable Dex actions** are defined at `src/features/dex/settings/authorityActions.ts:27-70`:

| Action | Label | Seed default | Group |
|---|---|---|---|
| `approve_gate` | Advance stage gates | `escalate` | gate |
| `send_back_stage` | Send a stage back | `escalate` | gate |
| `gate_advance_if_target_stage_queued` | Skip ahead to a queued stage | `block` | gate |
| `approve_deliverable_when_stage_manual` | Auto-approve deliverables on manual stages | `block` | deliverable |
| `tier_downgrade` | Downgrade to cheaper tiers | `auto` | quality |
| `override_quality_floor` | Override a quality-floor veto | `escalate` | quality |

**Explicitly NOT CEO-surfaced** per `authorityActions.ts:22-25`: `retry_task_*`, `tier_upgrade`, `switch_provider`, `pause_task`, `budget_*`, `file_proposal`, `veto_quality_floor`. Those are "operational decisions, not governance" and stay on their global seed.

Each of the 6 renders as a three-state pill: `auto` / `escalate` / `block` (inherit from global = shown as muted; project override = shown as highlighted). Writes a project-scoped `authority_rules` row. Ledgered via `AUTHORITY_RULE_UPSERTED` at `server/routes/dexAuthority.js:50-64`.

### Flow

Field edit → service call → `projects` or `authority_rules` row written → React Query invalidates `['project', id]` + `['authority-rules-all']` → next dispatch calls `resolveExecutionContext(projectId)` which live-reads fresh values (`server/services/stageSettings/executionContext.js:42-61`, confirmed no caching).

Every downstream consumer (scheduler, heartbeat, pipelineExecutor, taskRunner, manual) routes through the unified resolver — zero drift.

---

## 2. Engine pins

**Purpose.** Per-project + per-stage engine and model overrides. **Deliberately excluded from preset bundles** (orthogonal per-project CEO choice).

### What this pill controls — plain English

"Which AI runs my tasks, and how each stage approves its output." A project usually uses one default engine (like openclaw + Claude Sonnet), but CEO can override per stage — e.g. "use Opus for spec stage, Sonnet for build, cheaper Haiku for maintain."

### Plain-English glossary

- **Default engine** — which AI provider runs tasks when no per-stage override is set. `openclaw` (the gateway layer) is typical; `claude-code` / `cursor` are CLI-engine alternatives; `auto` lets the system pick.
- **Default model** — which specific model within the engine. Blank = use the engine's own default.
- **Per-stage engine override** — use a different engine for this specific stage only. Useful when one stage needs extra horsepower or cost control.
- **Per-stage model override** — same as above but for the model, not the engine.
- **Per-stage approval mode** — when a task in this stage finishes, who approves its deliverable?
  - `manual` = CEO reviews + approves.
  - `auto` = Dex auto-approves if validation passes.
  - `force_manual` = hard lock — even if Dex has authority grants to auto-approve, THIS stage requires CEO approval no matter what. Emergency escape hatch.
- **Wireframe mode** (design stage only) — should wireframe generation tasks run?
  - `off` = skip wireframes entirely.
  - `manual` = generate wireframes, then pause for CEO review.
  - `auto` = generate + auto-approve.
- **Per-stage min-tier override** — set a minimum quality tier for tasks in this stage. Prevents accidentally running an important stage on a cheap model.

### Fields

| Field | Target | Endpoint |
|---|---|---|
| Project default engine (`openclaw` / `claude-code` / `cursor` / `auto`) | `projects.build_engine` | `PUT /api/pipeline/projects/:id/build-engine` |
| Project default model | `projects.default_model` | same |
| Per-stage engine override (+ paired `model_engine_override`) | `project_stage_settings.engine_override`, `.model_engine_override` | `PUT /api/pipeline/projects/:id/stage-settings` |
| Per-stage model override | `project_stage_settings.model_override` | same |
| Per-stage approval mode (`manual` / `auto` / `force_manual`) | `project_stage_settings.approval_mode` | same |
| Per-stage wireframe mode (design only: `off` / `manual` / `auto`) | `project_stage_settings.wireframe_mode` | same |
| Per-stage min-tier override | `project_stage_settings.min_tier_override` | same |

### Layout

7-stage table: spec / design / build / test / launch / maintain / grow. Desktop table, mobile-stacks per stage card (matches current `StageSettingsDialog` responsive behaviour).

### `force_manual` visual lock

Per L5a (#015), when a stage's `approval_mode = 'force_manual'`, authority grants CANNOT override the manual requirement. The row shows a lock icon; hovering explains why. The same lock icon appears on the QA pill's `auto_run_qa_fixes` toggle when the current stage is `force_manual` (see §3 below).

---

## 3. QA

**Purpose.** Per-stage QA routing + per-project block mode + `auto_run_qa_fixes` grant.

### What this pill controls — plain English

**When a QA task finds bugs, what happens next?** That's the whole question this pill answers.

Every project has a `test` stage where QA tasks run. A QA task reads the built artefact, runs tests, and writes a QA report with one of three recommendations:
- **Ship** — looks good, pipeline advances to launch.
- **Fix Required** — bugs found; here are the fix tasks needed.
- **Block** — critical problems; pause pipeline.

This pill controls what the pipeline does in response to **Fix Required**: does it PAUSE and wait for CEO to review the bugs + approve the fix plan, OR does it AUTO-create the fix tasks + a re-test task and keep rolling?

### Plain-English glossary

- **Per-stage QA bug routing** — when a QA task at this stage says "Fix Required", how does the pipeline respond?
  - `pause` = stop the pipeline; CEO reviews the bug list and decides what to do.
  - `auto` = automatically materialise fix tasks + a re-test QA task, keep the pipeline running.
  - **Why per-stage?** The schema stores this per-stage so future stages can have their own QA cycles. Today QA only runs at the `test` stage in practice — so only the test row is editable; the others are greyed out. Think of this as "test stage controls" with room to grow.
- **QA block mode** — the project-wide fallback when a stage doesn't have its own setting:
  - `pause_until_authority` (current default) = always pause; require explicit CEO authority grant to proceed with auto-fix.
  - `auto_fix` = skip the pause; materialise fix tasks immediately.
  - *(Phase 3 pending — stored today, resolver wires later. See "Phase split" below.)*
- **Authority grant: auto-run QA fixes** — a specific authority rule that says "Dex can materialise + dispatch QA fix tasks without CEO approval **for this project**". If set to `auto`, the QA pipeline advances through Fix Required without pausing. If `escalate`, CEO approval is required on each QA Fix Required event. *(This is a NEW CEO surface — the authority action existed in the backend but wasn't editable from the UI until Phase 2.)*

### Fields

| Field | Target | Endpoint |
|---|---|---|
| QA bug routing per stage (test prominent; others greyed) — `pause` / `auto` | `project_stage_settings.qa_bug_routing` | `PUT /api/pipeline/projects/:id/stage-settings` |
| QA block mode — `pause_until_authority` / `auto_fix` | **NEW** `projects.qa_block_mode` (nullable, added P2a migration) | `PATCH /api/pipeline/projects/:id` |
| Authority grant: auto-run QA fixes (on/off) — **new CEO surface** | `authority_rules` row, `scope='project', project_id, role='dex', action='auto_run_qa_fixes', resolution='auto'|'escalate'` | `PUT /api/dex/authority-rules` (ledgered) |

### `auto_run_qa_fixes` is a new CEO surface

Today `auto_run_qa_fixes` is a recognised authority action in the backend (`server/services/stageSettings/constants.js:29`) and is consulted by `qaRouting.js`. But it is NOT in the CEO-facing `AUTHORITY_ACTIONS` list in `src/features/dex/settings/authorityActions.ts` — meaning there is no UI for a CEO to grant it today. Phase 2's QA pill promotes it to a first-class CEO toggle. No backend resolver change required; just new UI surface on top of existing plumbing.

### Phase split — `qa_block_mode`

Phase 2 stores the value in `projects.qa_block_mode`. Resolver wiring comes in a Phase 3 sub-slice (#001b residual) that extends `routeQaRecommendation` to branch on the column. Until Phase 3, the column is stored but ignored by the resolver — NULL or any written value preserves current L5 behaviour (pause-until-authority-granted).

### `force_manual` interaction

When the current stage `approval_mode = 'force_manual'`, the `auto_run_qa_fixes` toggle displays a lock icon + tooltip: "`force_manual` stage — authority grants cannot override. Lift stage mode to activate." Matches L5a (#015) hard-lock behaviour.

---

## 4. Notifications

**Purpose.** Per-project notification mode. Part of preset bundles.

### What this pill controls — plain English

**How loud are notifications for THIS project?** Global notification settings (which channel, quiet hours, digest timing) live in Dex HQ Settings — those apply to everything. This pill sets the per-project override: does CEO want to see every ping for this project, only see it when something breaks, or stay silent until a summary at the end?

### Plain-English glossary

- **Notification mode**:
  - `notify_auto_proceed` = every significant event pings CEO (all channels: app + telegram + chat). Good for high-stakes production work.
  - `pause_on_issue` = only ping when something goes wrong (errors, blocks, critical events). Good for long-running background work.
  - `silent_auto_proceed` = no pings during the run; CEO reads the summary at the end. Good for throwaway or smoke runs.

Any stage-level routing (QA pause, approval gate queued, etc.) still creates audit events as usual. "Notification mode" just controls whether CEO's phone buzzes / chat pings on each of those events.

### ⚠️ Open Decision A — storage strategy (LOCK IN DOC REVIEW)

Existing infra already supports per-project notification config via `notification_preferences` table with `scope='project', project_id=<id>`, consulted by `notificationDispatcher.resolvePreference` at `server/services/notificationDispatcher.js:299-334`. The cascade order is `compound_task > task > compound > project > event_type > global`. Adding a new `projects.notification_mode` column **would duplicate this concern**.

Three options:

### A1 — new column

```sql
ALTER TABLE projects ADD COLUMN notification_mode TEXT NULL;
```

- Enum `pause_on_issue` / `notify_auto_proceed` / `silent_auto_proceed`.
- Phase 3 sub-slice (#004) wires `resolvePreference` to consult the column before falling through to the existing cascade.
- **Pros:** simple enum, easy to reason about.
- **Cons:** duplicates `notification_preferences` scope='project'; Phase 3 work needed; eventual cleanup of the fallback.

### A2 — reuse `notification_preferences` *(recommended)*

- Pill writes `notification_preferences` rows with `scope='project', project_id=<id>, channels_json=<mode-bundle>`.
- Existing dispatcher resolver already consults these rows.
- Mode choices map to `channels_json` bundles:
  - `notify_auto_proceed` → `{app: true, telegram: true, chat: true}` for all events
  - `pause_on_issue` → per-event rules that mute info, escalate error/critical to telegram
  - `silent_auto_proceed` → `{app: true, telegram: false, chat: false}` for all events
- **Pros:** uses existing infrastructure; Phase 2 delivers full behaviour; no Phase 3 resolver work for notifications; #004 scope shrinks to "clean up the global fallback".
- **Cons:** Mode → rows expansion is a bit more plumbing; requires verifying the existing write endpoint for `notification_preferences` (add one if missing).

### A3 — hybrid

- `projects.notification_mode` as a high-level preset alias.
- Writing the column expands to `notification_preferences` rows at the handler level.
- **Pros:** simple CEO UX + existing resolver.
- **Cons:** dual write paths = dual invalidation; the worst of both worlds unless carefully managed.

### Fields (same under any option)

| Field | Endpoint (A1) | Endpoint (A2) |
|---|---|---|
| Notification mode (`pause_on_issue` / `notify_auto_proceed` / `silent_auto_proceed`) | `PATCH /api/pipeline/projects/:id {notification_mode}` | `PUT /api/dex/notification-preferences/project/:id {channels_json}` (verify path; add if missing) |
| Read-only summary: global channel routing, quiet hours, digest timing | — | — |
| Link to Dex HQ Settings → Notifications tab | — | — |

**My recommendation: A2.** Phase 2 ships fully wired; no Phase-3-pending label on this pill.

---

## 5. Reports

**Purpose.** Per-project reports generation policy. Part of preset bundles.

### What this pill controls — plain English

**How often does the pipeline write a completion report?** Today, a `completion-<timestamp>.md` file is written to the project's `docs/reports/` folder only when the project finishes (launch → maintain gate). CEO wants flexibility: for smoke runs, get a report per stage; for production, one final report; for some projects, no reports at all.

### Plain-English glossary

- **Reports mode**:
  - `final_only` (today's default) = write one completion report at the end (launch → maintain transition).
  - `every_stage` = write a completion report at every gate advance. Useful for smoke runs where CEO wants a per-stage trace.
  - `off` = never write completion reports. Useful for experimental / throwaway projects.

QA round reports (`docs/qa/round-N.md`) are written per QA task regardless of this setting. Smoke reports land in the smoke project's `docs/smoke-reports/` regardless (per L7 fix). This setting only controls the completion reports.

### Fields

| Field | Target | Endpoint |
|---|---|---|
| Reports mode — `final_only` (today's default) / `every_stage` / `off` | **NEW** `projects.reports_mode` (nullable, NULL = current `final_only` behaviour) | `PATCH /api/pipeline/projects/:id` |
| Read-only summary — see below | — | — |
| Link to open the Report tab (L7 ships the Files section there) | — | — |

### Read-only summary

Text surfaced inside the pill:

> **Today's behaviour (will change in Phase 3):**
> - Completion reports fire on `launch → maintain` gate transition only.
> - QA round reports are written on each QA task completion.
> - Smoke-run reports land in the smoke project's `docs/smoke-reports/` (per L7 fix).
>
> Phase 3 sub-slice (#012) will update `gateService.js:138` to consult `reports_mode` and fire reports per the selected value.

### Phase split

Phase 2: stores the mode on `projects.reports_mode`. Column is nullable; NULL or any stored value preserves today's `launch → maintain`-only behaviour until Phase 3 resolver wiring lands.

---

## 6. Integrations

**Purpose.** Per-project external-system setup. Ports the current `GitHub & Docs` tab content (`src/features/project/settings/GitHubDocsTab.tsx`) into a dedicated pill.

### What this pill controls — plain English

**How this project connects to the outside world** — GitHub for code, here.now for static previews, one-off doc actions. These are setup knobs (flip once per project), not daily tuning — hence their own pill, not bundled into General.

### Plain-English glossary

- **GitHub repository** — `owner/repo` slug. When set, task commits get mirrored to this GitHub repo.
- **Auto-push on commit** — toggle; when a task completes + commits locally, push immediately to the remote.
- **Create README Update Task** — one-click button that files a task in the engineering queue to rebuild `README.md` from the current architecture + brief + deliverables. Useful when docs drift.
- **here.now publishing** — Phase 3 placeholder; will wire to the `publish_static_site` toolbelt tool (see #003) for publishing wireframes/docs to a here.now preview URL.

### Fields

| Field | Target | Mechanism |
|---|---|---|
| GitHub repo slug | `projects.github_repo` | GitHubSection input (existing) |
| GitHub push enabled (toggle) | `projects.github_push_enabled` | GitHubSection toggle |
| GitHub push pending (read-only badge) | `projects.github_push_pending` | — |
| Create README Update Task (button) | Creates a `task` row via `createTask({task_type: 'readme', stage: 'maintain'})` | existing `createTask` service |
| *(Placeholder)* here.now publishing | Phase 3 wires to `publish_static_site` toolbelt tool (#003) | — |

### Why dedicated pill (not General)

These are setup one-offs: connect a repo once, regenerate README when docs drift. Frequent-use knobs (autonomy, timeout) live in General; integrations belong in their own pill so they don't clutter the hot path.

Future external-system integrations (here.now publishing per #003, Slack webhook, etc.) land here — Integrations is the pill name that scales.

---

## 7. Danger zone

**Purpose.** Per-project tool allowlist overrides for tools classified `danger_zone: true`.

### What this pill controls — plain English

**Which risky actions is Dex allowed to take for THIS project?** Every tool in the toolbelt that's marked "danger_zone" (like `git_push_force`, `delete_project`, `execute_shell_command`) goes through a permission gate. This pill lets CEO override the global permission per project — e.g. "globally block force-push, but for this specific demo project, allow it."

### Plain-English glossary

- **Per-tool allow / default / block** three-state control:
  - `allow` = this project can run this tool without any extra confirmation.
  - `default` = inherit whatever the global setting is (most settings sit here).
  - `block` = this project can NEVER run this tool, regardless of global.
- **Never-allowlistable tools** — some tools are so destructive they can never be blanket-allowed (e.g. `delete_project`). They're shown read-only; CEO always has to confirm each invocation. This is a safety rail that Phase 2 preserves.

### Fields

| Field | Target | Endpoint |
|---|---|---|
| Per-tool allow / default / block (three-state pill per danger-zone tool) | `dex_settings.danger_zone_allowlist` JSON map | `useDexSettings.set('danger_zone_allowlist', next)` |
| Read-only list of `never_allowlistable` tools + rationale | same JSON | — |

Shape of the JSON: `{ global: { [toolName]: boolean }, projects: { [projectId]: { [toolName]: boolean } }, never_allowlistable: string[] }`.

### Reuse

Lift `ToolPermissionsSection` sub-component out of `src/features/dex/settings/ProjectCard.tsx` into `src/features/project/settings/sections/DangerZoneSection.tsx`. Pure relocation — no logic change. Callers and callbacks wire through unchanged.

### Guard

The three-state control for actions in `never_allowlistable` is disabled (read-only) with a tooltip explaining why. Keeps parity with today's ProjectsTab behaviour.
