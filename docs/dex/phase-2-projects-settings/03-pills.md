# The seven pills

Pill order (locked 2026-04-21): **General / Engine pins / QA / Notifications / Reports / Integrations / Danger zone.** Most-used first, integrations middle-right, destructive last.

Each pill uses `SettingRow` + `SettingSection` from `src/features/dex/settings/SettingRow.tsx` for field layout — same primitive used across every Dex Settings tab. Auto-save on change; status indicator lives in the panel footer.

---

## 1. General

**Purpose.** Identity + autonomy + execution policy + authority overrides.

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
