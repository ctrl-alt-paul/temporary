# Presets

Four whole-panel bundles that CEO applies with one click. A preset sets **workflow** knobs across multiple pills + tables in a single action. Engine pins are **deliberately excluded** (see "Why engine pins are excluded" below).

## What presets are — plain English

A preset is a **saved combination of settings** designed for a specific way of working. Instead of flipping 10+ knobs individually every time you start a new project, click one preset and the panel sets them all at once.

The four presets cover the four most common modes CEO works in:

- **Production** — real work, CEO stays in the loop, nothing auto-ships.
- **Smoke** — throwaway runs (e2e harness, experiments), maximum automation, detailed trace.
- **Background** — long-running projects that CEO doesn't want to babysit; only interrupt when something breaks.
- **Off-hours** — overnight / weekend batches; don't wake CEO up; quiet hours honoured.

CEO can apply a preset, then fine-tune individual settings afterwards. Presets are starting points, not locks.

## What a preset sets

| Field | Source pill | Table.column |
|---|---|---|
| Autonomy mode | General | `projects.dex_autonomy_mode` |
| All-stage approval_mode | Engine pins | `project_stage_settings.approval_mode` (× 7 stages) |
| QA bug routing (per stage) | QA | `project_stage_settings.qa_bug_routing` (× 7 stages) |
| Wireframe mode (design stage) | Engine pins | `project_stage_settings.wireframe_mode` |
| `auto_run_qa_fixes` authority grant | QA | `authority_rules` row |
| Task timeout (enabled + minutes) | General | `projects.timeout_enabled`, `timeout_minutes` |
| Auto-retry (enabled + max) | General | `projects.auto_retry_enabled`, `auto_retry_max` |
| Notification mode | Notifications | `projects.notification_mode` (A1/A3) OR `notification_preferences` rows (A2) — see Open Decision A in `03-pills.md` §4 |
| Reports mode | Reports | `projects.reports_mode` |
| QA block mode | QA | `projects.qa_block_mode` |

## What a preset does NOT touch

- `projects.build_engine` / `projects.default_model`
- `project_stage_settings.engine_override` / `.model_override` / `.model_engine_override`
- `project_stage_settings.min_tier_override`
- GitHub repo config (`github_repo`, `github_push_enabled`)
- Tool allowlist (`dex_settings.danger_zone_allowlist`)
- Scheduling policy (`reschedule_buffer_min`, `max_reschedule_attempts`, `scheduling_slot_min`) — these are per-project tuning, not mode-bundle fields

## Why engine pins are excluded

Workflow mode ("how approvals and QA routing behave") and engine choice ("which AI model runs the task") are orthogonal. A CEO who deliberately pinned `opus` for Project X shouldn't have it silently swapped to `sonnet` because they clicked "Production." Keeping engine out of presets means the two decisions stack cleanly: "Production preset + my opus pin" just works.

The preset-preview diff modal includes a visible callout: "*Engine pins unchanged by this preset.*"

## Proposed bundles (CEO locks values in doc review)

### Production

| Field | Value |
|---|---|
| Autonomy | `manual` |
| All stage `approval_mode` | `manual` |
| QA bug routing (all stages) | `pause` |
| Wireframe mode (design) | `manual` |
| `auto_run_qa_fixes` authority | `escalate` |
| Timeout | enabled, 60 min |
| Auto-retry | enabled, 2 |
| Notification mode | `notify_auto_proceed` |
| Reports mode | `final_only` |
| QA block mode | `pause_until_authority` |

**Intent:** CEO keeps tight control; everything flows through review; no autopilot decisions.

### Smoke

| Field | Value |
|---|---|
| Autonomy | `autonomous` |
| All stage `approval_mode` | `auto` |
| QA bug routing (test stage) | `auto` |
| Wireframe mode (design) | `auto` |
| `auto_run_qa_fixes` authority | `auto` |
| Timeout | enabled, 45 min |
| Auto-retry | enabled, 2 |
| Notification mode | `silent_auto_proceed` |
| Reports mode | `every_stage` |
| QA block mode | `auto_fix` |

**Intent:** throwaway run; surface at end only; maximum automation. `autonomous` matches `auto` approvals (not `supervised`, which would contradict the auto-approval posture). 45-min timeout gives real smoke runs (20-60 min typical) headroom without masking genuine hangs. Mirrors today's `e2eSmokeService.seedSmokeProject` knobs.

### Background

| Field | Value |
|---|---|
| Autonomy | `autonomous` |
| All stage `approval_mode` | `auto` |
| QA bug routing | `auto` |
| Timeout | enabled, 240 min |
| Auto-retry | enabled, 3 |
| Notification mode | `pause_on_issue` |
| Reports mode | `final_only` |
| QA block mode | `auto_fix` |

**Intent:** long-running work; CEO doesn't want to babysit; alert only when something's wrong.

### Off-hours

| Field | Value |
|---|---|
| Autonomy | `continuous` |
| All stage `approval_mode` | `auto` |
| QA bug routing | `auto` |
| Timeout | enabled, 480 min |
| Auto-retry | enabled, 3 |
| Notification mode | `pause_on_issue` |
| Reports mode | `final_only` |
| QA block mode | `auto_fix` |

**Intent:** overnight / weekend batches; honours global quiet hours; non-critical notifications suppressed. Aligned with existing `dex_settings.quiet_hours_json`.

## Apply semantics

**Endpoint (P2b):**

```
POST /api/pipeline/projects/:id/apply-preset
Content-Type: application/json

{ "preset": "production" | "smoke" | "background" | "off-hours" }
```

Server-side orchestrator. Applies:
- 7 × stage-settings upsert (per-stage `approval_mode`, `qa_bug_routing`, `wireframe_mode` on design)
- 1 × `PATCH projects` (autonomy, timeout, auto-retry, notification_mode, reports_mode, qa_block_mode) — OR A2 path: 1 × `PATCH projects` (modes that stay columns) + N × notification_preferences rows
- 1 × authority-rule upsert (`auto_run_qa_fixes`)

Ledgers one of:
- `PRESET_APPLIED` on full success
- `PRESET_PARTIAL` on partial failure (writes attempted, some succeeded, some didn't — diff logged in the audit metadata for CEO rollback reference)

## Atomicity caveat

SQLite can't transact across handler boundaries (stage-settings, projects patch, authority upsert all land through separate service calls). `apply-preset` is a **best-effort** orchestrator — the ledger event is the rollback anchor. On partial failure:

- UI shows: "Preset partially applied. See audit for details. Re-apply?"
- `PRESET_PARTIAL` audit row contains `{written: [...], failed: [...]}` diff.
- CEO can manually adjust in individual pills OR re-apply the preset (idempotent — re-applying the same preset yields the same state).

## UI flow

1. CEO clicks preset button in sticky preset bar.
2. Preview diff modal opens: "*Applying 'Production' will change these fields:*" + list of current vs new values for each affected field.
3. Callout: "*Engine pins unchanged by this preset.*"
4. CEO confirms.
5. Single POST → response `{ok: true, audit_id, partial: false}` or `{ok: false, audit_id, partial: true, failed: [...]}`.
6. All React Query caches keyed on projectId invalidate.
7. Panel auto-refreshes; status indicator shows "Preset applied — Production".
