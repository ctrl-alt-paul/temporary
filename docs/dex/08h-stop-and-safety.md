# 08h — Stop, Resume & Safety Rails

**Scope:** The global STOP endpoints (graceful + hard), the resume endpoint, the Danger Zone allowlist storage, and the stale-credits safety handler (already specified in 08g, cross-referenced). These are the non-budget safety rails spec 05 describes.

---

## 1. STOP — two modes

Both are CEO-initiated (Dex never calls STOP on itself). UI surface: pulse strip `[STOP]` button opens a dropdown with graceful (primary) and hard (red, click-to-expand) options.

### 1.1 Endpoint

`POST /api/dex/stop`
```jsonc
{ "mode": "graceful" | "hard", "confirm": true, "reason": "optional free text" }
```

Returns: `{ ok: true, mode, stopped_at, counts: { running_tasks, cancelled_tasks, running_spawns } }`.

Requires `confirm: true` or server rejects — belt-and-braces against accidental hits.

### 1.2 Graceful stop

1. Set `dex_settings['dex_state'] = 'stopped_graceful'` via `settingsService.set('dex_state', 'stopped_graceful')`.
2. Scheduler + toolbelt wrapper both read this flag on every tick / invoke — new work is rejected (wrapper returns `{ ok: false, reason: 'dex_stopped' }`).
3. Running CLI spawns are **not killed** — they complete naturally.
4. In-flight HTTP calls continue to their natural conclusion.
5. Ledger rows are still written for completing work (this is audit-relevant state).
6. Returns immediately with current counts; the state persists until resume.

Expected duration = longest-running active task; shown in the confirm dialog by counting `tasks WHERE status = 'running'` + max attempt age.

### 1.3 Hard stop

1. Set `dex_settings['dex_state'] = 'stopped_hard'` via `settingsService.set('dex_state', 'stopped_hard')`.
2. Reject new work as per graceful.
3. Walk active CLI processes (from `cliEngineService` process registry) — SIGTERM, 5s pause, SIGKILL if still alive. Reuses existing `schedulerService.killSystemProcess` pattern.
4. Abort OC gateway streams via their `AbortController` registered when the stream was opened.
5. Cancel all active pipelines — `UPDATE pipelines SET status = 'cancelled', cancellation_reason = 'hard_stop' WHERE status = 'running'`.
6. Mark orphaned tasks `status='blocked', status_reason='hard_stop'`.
7. Write one ledger row `{ tool_name: 'hard_stop', actor: ctx.actor, severity: 'danger', output_json: { counts } }`.

Warns in confirm dialog:
- "In-flight OC gateway charges may still post after abort (provider's books)."
- "N tasks will be marked blocked and need manual restart."

### 1.4 Resume

`POST /api/dex/resume` → clears `dex_state` (`settingsService.set('dex_state', null)`), schedulers tick back into normal operation. Any `blocked` tasks from hard stop stay blocked; CEO restarts them individually.

## 2. `dex_settings` usage

Note: `runtime_config` in the existing schema is a `projects.runtime_config` JSON column (per migration 014), NOT a KV table. Phase B introduces `dex_settings` (created alongside dex_global_notes in migration 061 — see 08a §4b) as the small key-value store for Dex-wide flags.

Keys used in Phase B (stored as JSON values for uniformity):

- `dex_state` — `null` | `'stopped_graceful'` | `'stopped_hard'`
- `ledger_retention_days` — integer, default 90
- `budget_gate_bootstrap_days` — integer, default 7
- `danger_zone_allowlist` — JSON object (see §3.1)

Access helper in `server/services/dex/settingsService.js`:

```js
export function get(key, defaultValue) { ... }     // JSON.parse the value_json
export function set(key, value) { ... }            // JSON.stringify + upsert + bumps updated_at
export function subscribe(key, callback) { ... }   // in-process change notifier
```

## 3. Danger Zone allowlist

Per spec 04 §5, certain tools only bypass approval in autonomous mode if allowlisted. We need a persistent, per-project (with global default) toggle store.

### 3.1 Storage

Stored as a JSON blob under the `danger_zone_allowlist` key in `dex_settings` (see §2). Shape:

```jsonc
{
  "global": {
    "delete_task": false,
    "reset_task": false,
    "publish_definition_version": false,
    "revert_definition": false,
    "approve_proposal": false,
    "create_project_from_brief": false
  },
  "projects": {
    "proj-abc": { "delete_task": true }    // per-project overrides
  },
  "never_allowlistable": [
    "approve_gate",
    "send_back_stage"
  ]
}
```

Writes to this row go through the toolbelt as a `set_danger_zone` tool (ledgered, reversible).

Resolution at check time: `projects[projectId][tool] ?? global[tool] ?? false`. `never_allowlistable` tools skip resolution entirely and always require approval.

When Phase C needs a richer UI (per-tool rationale, temporary enablements with expiry), we can migrate to a table. JSON is adequate for Phase B's single-user supervised mode.

### 3.2 Service

`server/services/dex/gates/dangerZoneGate.js`:

```js
export function isAllowed(toolName, ctx) {
  // returns true = bypass approval; false = queue approval
  const config = loadConfig()
  if (config.never_allowlistable.includes(toolName)) return false
  const project = ctx.projectId ? config.projects[ctx.projectId] ?? {} : {}
  return project[toolName] ?? config.global[toolName] ?? false
}
```

Cached in-process, invalidated on `set_danger_zone` tool calls.

### 3.3 Dex Settings Danger Zone UI

Stub only in Phase B — read-only JSON view at `/dex/settings/danger-zone`. Spec 02 owns the polished toggle grid.

## 4. Stale-credits handler

Implemented as part of 08g §5.4. Cross-referenced here because it's a "safety rail" in the spec 05 sense — belongs in the mental model even if the code lives elsewhere.

Additional safety: when entering the `> 2h` stale state, also set `dex_state = 'stopped_graceful'` (via `settingsService`) with reason `credits_stale_provider_down`. CEO must explicitly resume once credentials are refreshed. This is more aggressive than spec 05 §7 (which says "pause autonomous actions"); the aggressive variant is justified because stale credentials could be masking a real issue (OAuth expired, provider outage).

Alternative: only auto-stop when a provider fetch has been failing for > 2h *and* current utilisation is > throttle threshold. Softer. Decide during implementation.

## 5. Auto-resume policies

Not in Phase B — CEO manually resumes. Auto-resume requires knowing why the stop fired; we don't model that cleanly enough yet. Deferred to Phase C when Dex starts proposing its own stops.

## 6. Pulse strip integration

The existing pulse strip in the nav (pre-Dex-HQ) renders a Credits % chip. Add:

- Red `[STOP]` button with dropdown (graceful default, hard click-to-expand).
- If `dex_state != null`, show a "DEX STOPPED" banner with resume button.

Phase B.2 (Dex HQ) replaces the pulse strip with a richer one; Phase B just adds these two elements to the current strip.

## 7. Tests

- Graceful stop: start a 5-minute task, call stop, verify task completes, verify new toolbelt calls rejected.
- Hard stop: start a long-running CLI spawn, call hard stop, verify process killed within 6s, verify orphan tasks marked blocked.
- Resume: after graceful stop, resume, verify new toolbelt calls succeed.
- Danger Zone: allowlist off → tool requires approval; allowlist on globally → bypass; project override beats global.
- `never_allowlistable` tool always requires approval regardless of config.
- Stale credits > 2h → dex_state becomes stopped_graceful with reason.

## 8. Out of scope

- Auto-resume (Phase C).
- Per-agent pause (spec 05 §6.3 says per-project mode dropdown handles this; Phase B wires dropdown to `projects.dex_autonomy_mode`).
- "Drain window" — a pre-graceful mode where Dex stops new work but wraps up a specific project. Nice-to-have, not Phase B.
