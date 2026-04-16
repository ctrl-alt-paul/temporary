# Phase D — Dex HQ (Spec 02)

**Status:** Planning (started 2026-04-16)
**Branch:** `phase-d-dex-hq`
**Scope:** The CEO-facing Dex HQ page — three-column layout, dual-transport chat (WebSocket + CLI SSE), canvas with Activity/Approvals/Plan/History tabs, session model, pulse strip, settings page (10 tabs), per-project overrides, mobile layout, existing-page integration hooks.

---

## 1. Exit criteria

Phase D is done when:

1. `/dex` route renders the three-column layout (left rail, chat centre, canvas right) on desktop and tabbed layout on mobile.
2. Pulse strip shows 5 live metrics (running, approvals, credits %, failures, heartbeat) + Sleep + STOP controls.
3. Left rail lists all projects with mode dropdowns and live status, plus session sidebar (global + per-project + ad-hoc).
4. Chat supports dual transport: OC Gateway (WebSocket) and CLI engines (claude-code/codex/cursor via SSE) with `--resume` session persistence.
5. Canvas has four tabs: Activity (chrono feed), Approvals (actionable queue), Plan (pending plan display), History (decision log).
6. Session model: global (always present), per-project (auto-created), ad-hoc (user-named). Unread badges per session.
7. Chat input supports `@project`/`@agent` mentions, `/commands`, and a click-insertable toolbar.
8. Approvals tab renders all 11 item types with inline approve/reject/defer + link-out actions.
9. `/dex/settings` page has 10 tabs covering all ~35 configurable values — zero hardcoded defaults in production code.
10. Per-project Dex overrides in project settings dialog (autonomy mode, Telegram routing, danger zone, max concurrent).
11. Sidebar nav item "Dex HQ" between Projects and Calendar with unread approvals badge.
12. Idle state shows "Dex is watching" card; heartbeat timestamp ticks in pulse strip.
13. Persona prompt editor (Tab 10) stores/loads from `dex_settings['persona_prompt']`.
14. Memory architecture: session summarisation at configurable threshold, notes compaction.

## 2. Decisions from planning chat (not in spec 02)

These decisions were made during Phase D planning and override or extend spec 02:

| # | Decision | Rationale |
|---|---|---|
| D1 | Chat uses **WebSocket** (OC Gateway) OR **SSE** (CLI engines), not SSE-only as spec §7.2 says | Spec drift — repo already uses WS for gateway chat. CLI engines use SSE via `spawnCliChatStream`. Dual transport matches IdeasLabPage pattern. |
| D2 | Dex HQ chat agent target = **`main` OC agent** via gateway, not a separate `~/.openclaw/agents/dex/` | No dex agent dir exists. Main IS Dex. Session keys prefixed `dex-hq:`. |
| D3 | Session type stored as explicit `type` column: `global`, `project`, `adhoc`, `system` | Existing `dex_sessions` rows (from ledger) get `type = 'system'` and don't appear in chat sidebar. |
| D4 | `dex_sessions` expanded (ALTER) rather than new table | One table, expand it. Simpler. |
| D5 | Pulse strip is **page-scoped** (only visible on `/dex`) | Not a global StatusBar replacement. Simpler, no regression risk. |
| D6 | Left rail is **inside the page content** (three internal columns) | Global sidebar stays unchanged. Dex HQ's rail is page-internal, like ProjectChat's split panel. |
| D7 | Plan tab stores pending plan as `dex_messages` row with `plan_json` | No new table. Plan approval is inline approve/reject. |
| D8 | Settings at `/dex/settings` (gear icon in pulse strip) | Not nested under global `/settings`. Also linked from global Settings page. |
| D9 | CLI engines supported for Dex HQ chat via `--resume` | All three CLIs (claude-code, codex, cursor) support persistent sessions. `dex_sessions.cli_session_id` column added. |
| D10 | Global session + CLI engine defaults to PS codebase path | Configurable via `dex_settings['dex_global_project_path']`. |
| D11 | Per-session engine/model override via header dropdowns | Same pattern as ProjectChatPage. Stored in `dex_sessions.engine`/`dex_sessions.model`. |
| D12 | All settings backed by `dex_settings` KV or dedicated tables | Services read via `settings.get(key, default)` at runtime. Seed migration populates all keys. |
| D13 | Persona prompt versioning via `persona_prompt_history` JSON array | Replaces spec §3.4's git-based revert (no dex agent dir exists). Simpler, self-contained. |
| D14 | Revert UI on History tab entries | Spec 04 §4 requires revert mechanism. Each ledger row with `compensating_action` gets a [Revert] button. |
| D15 | Telegram reminders for stale approvals (1h/4h/24h) | Spec §4.2 requires this. Heartbeat slow-tick checks stale approvals and dispatches via notificationDispatcher. |

## 3. Spec drift corrections

| Item | Spec 02 says | Reality | Action |
|---|---|---|---|
| Chat transport | "SSE — the only place we use SSE" (§7.2) | WebSocket via gateway + SSE for CLI | Build dual transport (D1) |
| Dex agent dir | `~/.openclaw/agents/dex/` (§1.1) | Does not exist; main agent IS Dex | Use `main` agent via gateway (D2) |
| `dex_sessions` shape | session_key, type, summary_text, archived, last_active_at (§11) | Minimal: id, project_id, started_at, ended_at, title, summary, tokens, cost | Expand via migration (D4) |
| `dex_messages` table | Migration 059 (§11) | Does not exist | Create in 10a |
| Highest migration | "055" (00-index.md) | Actually 069 | New migrations start at 070 |
| Persona prompt storage | OC agent config file (§3.4) | No dex agent exists | Store in `dex_settings['persona_prompt']` (D12) |

## 4. Dependency order

```
10a-migrations          ─►  070 dex_sessions expansion, 071 dex_messages, 072 settings seed
10b-settings-backend    ─►  settings API routes, service hardcode→settings.get() migration
10c-settings-page       ─►  /dex/settings page with 10 tabs, all ~35 settings editable
10d-routing-layout      ─►  /dex route, three-column shell, responsive layout, nav item
10e-pulse-strip         ─►  5 metrics + Sleep + STOP (reads /api/dex/heartbeat)
10f-left-rail           ─►  projects list + mode dropdown, sessions sidebar, unread badges
10g-chat-core           ─►  dual-transport chat (WS + SSE), message rendering, input bar
10h-chat-features       ─►  @mentions, /commands, toolbar, system events, Dex-initiated badge
10i-canvas-activity     ─►  Activity tab (chrono feed, filters, group-by-project toggle)
10j-canvas-approvals    ─►  Approvals tab (11 item types, inline actions, link-outs)
10k-canvas-plan-history ─►  Plan tab + History tab
10l-session-model       ─►  global + per-project + ad-hoc sessions, memory architecture, summarisation
10m-mobile              ─►  single-column tabbed layout, collapsed pulse strip, drawer nav
10n-integration-hooks   ─►  project detail badge, calendar chip, proposals badge, nav badge
```

Build groups:

- **Group 1 (foundation):** 10a, 10b — migrations + settings backend. Unblocks everything.
- **Group 2 (settings UI):** 10c — full settings page. Can build in parallel with Group 3.
- **Group 3 (page shell):** 10d, 10e, 10f — route, layout, pulse strip, left rail.
- **Group 4 (chat):** 10g, 10h — dual-transport chat + features. Depends on Group 3.
- **Group 5 (canvas):** 10i, 10j, 10k — all four canvas tabs. Depends on Group 3.
- **Group 6 (sessions + memory):** 10l — session lifecycle, summarisation. Depends on Groups 4+5.
- **Group 7 (polish):** 10m, 10n — mobile layout, integration hooks. Depends on Groups 4+5.

## 5. Sub-doc map

| Doc | Covers |
|---|---|
| `10a-migrations.md` | Migrations 070-072: dex_sessions expansion, dex_messages table, settings seed |
| `10b-settings-backend.md` | Settings API routes, hardcode→settings.get() migration across services |
| `10c-settings-page.md` | `/dex/settings` — 10 tabs, all ~35 configurable values, agent config CRUD |
| `10d-routing-layout.md` | `/dex` route, App.tsx, Sidebar nav item, three-column responsive shell |
| `10e-pulse-strip.md` | 5 metrics, Sleep dialog, STOP confirm, heartbeat polling |
| `10f-left-rail.md` | Projects list + mode dropdown, sessions sidebar, unread badges, collapse |
| `10g-chat-core.md` | Dual-transport (WS + SSE), message types, streaming, input bar, session resume |
| `10h-chat-features.md` | @mentions, /commands, toolbar, system events, Dex-initiated badge, attachments |
| `10i-canvas-activity.md` | Activity tab — chrono feed, filters, group-by-project, infinite scroll |
| `10j-canvas-approvals.md` | Approvals tab — 11 item types, inline resolve, link-out, defer, stale badge |
| `10k-canvas-plan-history.md` | Plan tab (pending plan display + approve) + History tab (decision log) |
| `10l-session-model.md` | Global/project/ad-hoc lifecycle, memory layers, lazy summarisation, notes compaction |
| `10m-mobile.md` | Single-column tabbed layout, collapsed pulse, drawer, responsive breakpoints |
| `10n-integration-hooks.md` | Project detail mode badge, calendar chip, proposals source badge, nav approvals badge |

## 6. Migration numbers

| # | Table / change | Spec ref |
|---|---|---|
| 070 | `dex_sessions` ALTER: add type, cli_session_id, engine, model, archived, last_active_at; backfill existing rows as type='system' | 02 §11, D3/D4/D9/D11 |
| 071 | `dex_messages` CREATE: id, session_id, role, body, plan_json, operation_json, meta_json, created_at | 02 §11, D7 |
| 072 | `dex_settings` seed: ~15 new keys for all hardcoded values | 02 §9, D12 |

_Last updated: 2026-04-16_
