# Dex HQ — UI & Interaction Spec

**Status:** Locked (2026-04-14)
**Scope:** The dedicated Dex HQ page — page composition, session model, memory architecture, interaction patterns, Settings page structure, mobile shape, and existing-page integration hooks.

---

## 1. Framing

Dex HQ is the CEO's daily driver. It replaces nothing — it *coordinates everything*. You sit here to direct Dex, review what he's done, approve what he's queued, and watch the cross-project pulse. The chat is the conversation; the canvas is the evidence.

### 1.1 Dex runtime boundary — OC agent + PS supervisor

Dex has a **dual home**:
- **Dex-the-persona** lives as an **OpenClaw agent** at `~/.openclaw/agents/dex/` (existing; harbourmaster to be removed). This is where reasoning runs (Claude Code CLI / OC gateway per tier ladder in spec 01), conversation state is held, Telegram messages route, and the agent identity lives.
- **Dex-the-supervisor** lives as a **PS-side service** (`server/services/dex/*`). This is where the heartbeat loop runs, the toolbelt wrapper dispatches calls, concurrency/budget/Danger-Zone gates enforce, and the action ledger is written.

Communication: PS supervisor invokes Dex reasoning via the OC gateway (same mechanism used for any OC agent session). Dex's structured outputs (tool calls) are parsed by the PS supervisor, which executes them against PS API routes. Tool results stream back to Dex's session for continuation.

Practical implication: Dex's persona prompt is an OC agent config file, not a PS OS definition. Sub-agents (Rift/Nova/Knox/Stitch/Stride/Echo) are **not** OC agents — they're on-demand engines (CLI or OC gateway) that Dex dispatches via spec 01's tier ladders.

## 2. Page composition

```
┌─ Pulse strip (always visible, ~56px) ─────────────────────────────────┐
│ ● 3 running · 2 approvals · Credits 78% · 1 failure · [Sleep] [STOP] │
├─ Left rail ────┬─ Chat (dominant centre) ──────┬─ Canvas (right) ────┤
│                │                                │ [tabs]              │
│ PROJECTS       │  Global · Project A · ...      │  Activity (default) │
│ ● Project A    │                                │  Approvals          │
│   autonomous ▾ │  Messages flow here.           │  Plan               │
│ ● Project B    │  Dex-initiated and CEO.        │  History            │
│   supervised ▾ │                                │                     │
│                │  @project · @agent · /cmds     │  [contextual body]  │
│ SESSIONS       │  supported in input.           │                     │
│ · Global       │                                │  Shrinkable; hide   │
│ · Project A    │  ▼ input area                  │  via tab close for  │
│ · Project B    │                                │  full-width chat.   │
│ · [+ Ad-hoc]   │                                │                     │
└────────────────┴────────────────────────────────┴─────────────────────┘
```

### 2.1 Pulse strip (top, 56px)

Five items left to right, two controls right-aligned:

| Item | Meaning | Click |
|---|---|---|
| **● Running** | Live count of executing jobs across all projects | Jumps to Calendar running band |
| **Approvals** | Items waiting on CEO input | Opens Approvals tab in canvas |
| **Credits %** | Highest-pressure window across providers | Opens Credits page |
| **Failures today** | Count since 00:00 local | Filters activity feed to failed |
| **Heartbeat** | "last check 15s ago" — shows Dex is watching | Hover: what he's monitoring |
| **[Sleep]** | Toggle Dex sleep with duration picker | Confirm dialog + duration |
| **[STOP]** | Hard-kill all running jobs + pause Dex everywhere | Confirm dialog |

`[Sleep]` ≠ `[STOP]`. Sleep prevents *new autonomous actions* for chosen duration. STOP kills currently-running work.

### 2.2 Left rail (240px, collapsible to 56px)

Two sections:

**PROJECTS** — each card shows:
- Colour dot (project colour)
- Project name
- Live status ("idle" · "Knox building" · "waiting on gate")
- **Mode dropdown** — `manual` · `supervised` · `autonomous` · `continuous`
- `↗` button → navigates to project detail page

Click project card (not dropdown, not `↗`) → solo-filter the feed and chat sessions to that project.

**SESSIONS** — chat session sidebar:
- `· Global` (default landing, always present)
- `· Project A`, `· Project B` — auto-created on first interaction, persistent
- `· [+ New ad-hoc]` — creates user-named session for specific topics
- Unread badge per session
- Archive/rename on right-click

### 2.3 Chat (centre, dominant)

Reuses the Project Chat architecture pattern (message list + streaming + Canvas operations).

Message types:
- **CEO message** — right-aligned, plain
- **Dex response** — left-aligned, streamed
- **Dex-initiated** — left-aligned, small `↗ Dex reached out` badge
- **System event** — centred inline, muted ("Knox completed `feature: auth` · 14m · $0.08")
- **Approval reference** — clickable chip inline ("Approval needed: file PS platform proposal")

Input area:
- Text box (multi-line, auto-expand)
- `@` trigger → autocomplete for projects and agents (`@Project A`, `@Knox`)
- `/` trigger → commands: `/pause`, `/status`, `/approve-all`, `/stop-all`, `/sleep 2h`, `/report`
- Click-insertable toolbar below input (chip buttons for mentions + slash commands, no keyboard needed)
- Attachment: images, links (not files — files belong to projects)
- Send via button or Cmd/Ctrl+Enter

### 2.4 Canvas (right, tab-switchable)

Four tabs:

1. **Activity** (default) — chronological feed of Dex tool calls + sub-agent runs + system events. Flat chrono default; toggle to group-by-project. Filters: project · agent · status · time range. Infinite scroll.
2. **Approvals** — queue of items needing CEO decision (see §4).
3. **Plan** — active plan.json (if Dex has proposed a bulk plan not yet applied). Empty state: "No plan pending. Last applied plan: [link]".
4. **History** — Dex's own action history (tool calls, decisions, proposals filed, recoveries). Distinct from Calendar History (which is job executions). Different grains: calendar = jobs, Dex HQ = decisions.

Canvas is shrinkable to an icon rail; hide entirely via tab-close for full-width chat.

## 3. Session model & memory architecture

### 3.1 Sessions (hybrid: global + per-project + ad-hoc)

| Session type | Creation | Scope | Purpose |
|---|---|---|---|
| **Global** | Exists always | All projects | Default home, cross-project ops, CEO preferences, strategic |
| **Per-project** | Auto-created on first interaction | One project | Project-specific conversation, context auto-scoped |
| **Ad-hoc** | Manual via `[+ New ad-hoc]` | User-defined | Topic-scoped discussions (e.g. "Q3 planning") |

Dex-initiated messages route to the *relevant* session: cross-project concerns → Global; project-specific → that project's session. Unread badge appears on the session.

### 3.2 Memory layers

| Layer | Storage | Lifespan | Loaded when | Budget |
|---|---|---|---|---|
| Dex persona prompt | OS definition (versioned) | Permanent | Always | ~1k tokens |
| Global memory | `dex_global_notes.md` (auto-curated) | Permanent | Always | ~2k tokens |
| Project memory | `dex_project_{id}_notes.md` per project | Permanent | When scoped to project | ~3k tokens |
| Session history | `dex_sessions` table | Recent verbatim + summary | For active session only | ~8k verbatim + 1k summary |
| Retrieved ledger | `dex_action_ledger` query | Last 24h flat, older on demand | On demand | ~2k tokens |
| Live state | In-memory snapshot | Current tick | Always | ~1k tokens |

**Total context budget per Dex invocation: ~18k tokens in.** Never exceeds. Never loses facts (curated into notes).

### 3.3 Summarisation (lazy, configurable)

Trigger: when session verbatim history exceeds threshold (**default 10k tokens**, adjustable in Settings → Memory).

Process:
1. Oldest messages rolled off verbatim store
2. Summary regenerated by a background job (itself a Dex sub-invocation)
3. Session-level summary stored in `dex_sessions.summary_text`
4. Session notes appended to relevant memory file (`dex_project_X_notes.md` or `dex_global_notes.md`)

Result: long-running conversations stay performant, facts survive in notes.

### 3.4 Dex persona

Dex's persona prompt lives as an **OpenClaw agent config** at `~/.openclaw/agents/dex/` (not as a PS OS definition — see §1.1). Editable via Dex Settings → Persona Prompt tab, which writes to the agent config file and triggers OC to reload. History preserved via git on the agent config file (same mechanism as other OC agents). Revert = git checkout of previous commit.

## 4. Approvals queue (canvas tab)

**Storage: no separate table.** Approvals are `notifications` rows (spec 06 §3) where `actions_json IS NOT NULL AND read_at IS NULL`. The Approvals tab is a view over the notifications store, filtered and sorted by severity + age. This keeps approvals, chat messages, and system notifications unified in one persistent store.

### 4.1 Item types

| Type | Origin | Resolution |
|---|---|---|
| Gate advance | Dex decides stage is ready | Inline approve / reject |
| Proposal filed | Dex assessed something — improvement, failure response | Link-out to Proposals page |
| Danger Zone action | Playbook edit, validation rule change, etc. | Inline confirm + diff preview |
| Budget threshold crossed | Spend gate hit; Dex pauses, asks to continue | Inline approve / pause |
| Plan apply | Rift produced plan.json; supervised mode blocks on approve | Link-out to Plan tab |
| New project creation | Dex wants to create new project (even in autonomous mode) | Inline confirm + brief preview |
| CEO info request | Dex asks clarifying question before acting | Reply in chat |
| Schedule conflict | Two jobs want same slot | Inline choose priority |
| Credit window warning | Provider window near limit | Inline throttle / continue |
| Stalled human task | `manual_in_progress` task idle >24h | Inline reassign / dismiss |

### 4.2 Resolution mechanics

- **Inline**: approve / reject / defer buttons on the card. Decision logged to Dex action ledger.
- **Link-out**: opens relevant page (Proposals, Plan tab, etc.) with context pre-loaded.
- **Defer**: moves to back of queue, marks "deferred N times" badge.
- **Expiry**: items stay indefinitely with "stale" badge after 1h. Telegram reminders at 1h / 4h / 24h. No auto-resolution.

## 5. Escalation flow (Dex → CEO)

| Severity | Channels fired |
|---|---|
| **Hard escalation** (task failed twice, budget breach, error needing judgment, new project creation) | Pulse strip badge · Approvals item · Telegram with approve/reject buttons · Chat message |
| **Soft approval** (plan apply, minor config change) | Pulse strip badge · Approvals item |
| **Info only** (heartbeat report, completed work) | Activity feed only, no interrupt |

## 6. Heartbeat — "Dex is watching"

Dex runs a continuous supervisor loop that never sleeps unless explicitly set via Sleep Dex.

### 6.1 What he monitors (default intervals, configurable in Settings → Heartbeat)

- Event hook wakes: task completed, failed, gate pending, deliverable ready (near-instant via event-table polling 5s)
- Credits snapshot: every 5 min
- Budget burn check: every 5 min
- Stalled-task scan: every 30 min
- Ledger integrity: every 1h

### 6.2 Idle UX

When nothing needs action:
- Centre chat shows **"Dex is watching"** card
- Heartbeat timestamp in pulse strip ticks
- Tooltip on heartbeat: "3 projects · 2 running jobs · last check 15s ago"
- No unsolicited chat messages unless something changes
- Calm, restful — not noisy.

### 6.3 Sleep Dex (explicit only)

Pulse strip `[Sleep]` button:
- Duration picker: 30m · 1h · 2h · 4h · overnight · until tomorrow · indefinite (until manually resumed)
- When sleeping: heartbeat paused, autonomous actions paused, pulse strip shows `💤 sleeping for X`
- STOP remains functional during sleep (emergency)
- Resume: any click on Sleep button or automatic at duration end

## 7. Chat input behaviour

### 7.1 Mentions & commands

- **`@project-name`** — scopes the message to a project; Dex routes reply to that project session automatically
- **`@agent-name`** (Rift · Nova · Knox · Stitch · Stride · Echo) — talks to a sub-agent directly; Dex may relay or respond on their behalf
- **`/commands`** — quick ops:
  - `/pause` — pause current project's autonomy
  - `/resume` — resume it
  - `/status` — one-liner status on current scope
  - `/approve-all` — resolves all pending approvals (confirm dialog)
  - `/stop-all` — STOP equivalent (confirm)
  - `/sleep 2h` — Sleep Dex for duration
  - `/report` — generates current project summary report
- **Toolbar** below input provides click-insertable chips for the above (no keyboard dependency)

### 7.2 Rich rendering

- Inline code blocks
- Links (projects, tasks, jobs, proposals — clickable chips)
- Approval reference chips (click → opens approval in canvas)
- Streamed responses (SSE — the only place we use SSE)

## 8. Mobile shape

Chat-dominant single column. Tab switcher at top (like Ideas page pattern):

```
[ Chat | Canvas ]   — top tab switcher
┌──────────────────┐
│  (active view)    │
│                   │
└──────────────────┘
[ ⋮ Projects ]     — top-left drawer toggle
[ + Session ]      — header action
```

- Tap chat tab → chat fills screen
- Tap canvas tab → canvas fills screen; internal sub-tabs (Activity · Approvals · Plan · History) become chip filters at top
- Left-rail projects → top drawer (tap to expand)
- Pulse strip collapses to two badges: running count + approvals count (tap to expand full strip)
- Long-press project in drawer → mode dropdown

## 9. Dex Settings page

New route: `/settings/dex` (also linked from main Settings page as "Dex" tab).

### 9.1 Tabs

| Tab | Contents |
|---|---|
| **General** | Default autonomy mode for new projects · global concurrency cap · session summarisation threshold (default 10k tokens) |
| **Agents** | Per-agent ladder editor (from spec 01-agents-and-tiers.md) · max parallel sessions · enable/disable per agent · sub-agent engine overrides |
| **Danger Zone** | Allowlist: can Dex modify playbooks? create validation rules? edit PS code? create projects? (each requires approval vs autonomous toggle) |
| **Budget** | Daily / weekly spend caps · Credits forecast thresholds · burn-rate alerts · which actions gate on budget |
| **Notifications** | Per-project Telegram config · default escalation routing · approval-reminder cadence |
| **Escalation Routing** | Per severity level (hard / soft / info) → which channels (pulse / approval / Telegram / chat) |
| **Heartbeat** | Intervals: event polling · credits polling · stalled-task scan · ledger check |
| **Memory** | Retention: action ledger (days) · per-project notes summarisation cadence · session verbatim threshold · manual "compact now" button |
| **Personality** | Tone (formal / casual) · verbosity (terse / detailed) · proactive level (quiet / chatty) |
| **Persona Prompt** | View/edit Dex's OpenClaw agent config · revert via git history |

### 9.2 Per-project overrides

Each project's existing Settings dialog gets a new "Dex" section:
- Autonomy mode (inherits global default, can override)
- Telegram routing for this project
- Danger Zone overrides for this project
- Max concurrent sub-agents for this project

### 9.3 Settings inventory — everything configurable without code edits

Every value referenced across specs 01–06 as "default" or "configurable" lives in one of the tabs above. Explicit roster:

| Setting | Tab | Default | Source spec |
|---|---|---|---|
| Autonomy mode per new project | General | `manual` | 00, 02 |
| Global concurrency cap per agent | Agents | 2 | 01 |
| Agent tier ladder (engine+model per tier) | Agents | per spec 01 §3 | 01 |
| Per-agent task-type max-tier caps | Agents | per spec 01 §3 | 01 |
| Summarisation threshold (tokens) | Memory | 10k | 02 |
| Ledger retention (days) | Memory | 90 | 04 |
| Heartbeat intervals (event poll, credits, stall scan, ledger) | Heartbeat | 5s / 5m / 30m / 1h | 02 |
| Personality — tone / verbosity / proactive level | Personality | neutral | 02 |
| Dex persona prompt | Persona Prompt | shipped default | 02 |
| Danger Zone allowlist (per tool) | Danger Zone | all off | 04, 05 |
| Budget gates (global + per-project) | Budget | $10/mo global seed | 05 |
| Budget threshold percentages (warn/throttle/stop) | Budget | 70 / 85 / 95 | 05 |
| Default timezone | General | `Australia/Brisbane` | 05 |
| Telegram bot token | Notifications | required | 06 |
| Telegram chat ID | Notifications | required | 06 |
| PS_PUBLIC_URL (for Telegram deep-links) | Notifications | tailnet URL | 06 |
| Daily digest time | Notifications | 07:00 local | 06 |
| Quiet hours + critical override | Notifications | off | 06 |
| Per-project subscription level | project settings | `normal` | 06 |
| Per-event-type channel routing | Notifications | per spec 06 §5 | 06 |
| Bundle window (minutes) | Notifications | 5 | 06 |
| Polling cadence (unread-count / full / active) | Notifications | 5s / 30s / 2s | 06 |
| Snapshot cadence (credits poll) | Budget | 5m | 05 |
| Escalation routing per severity | Escalation Routing | per spec 02 §5 | 02 |
| Stale-credits time-scaling thresholds | Budget | 30m / 2h | 05 |

**Rule: no hardcoded defaults in production code.** Seed migrations populate these on first boot; every value is editable via settings UI thereafter.

## 10. Existing-page integration hooks

Dex HQ is the hub, but Dex surfaces on other pages too.

| Page | Dex surface |
|---|---|
| **Project Detail** | Mode badge in header · Dex activity mini-feed (last 5) · "run by: Knox" attribution on task cards · gate readiness assessment from Dex |
| **Calendar** | Agent icon on every job block · "Dex is watching" chip in pulse strip · filter for Dex-scheduled jobs · per spec 03 |
| **Proposals** | Source badge ("filed by Dex" / "from scan" / "manual") · Dex analysis section in proposal detail · Dex can read via tool calls |
| **Credits** | Dex's forecast line on utilisation charts · "Dex paused Knox due to budget" banner when applicable |
| **Notifications (rebuild)** | Dex events as a dedicated category · approval reminders · escalation routing controlled from Dex Settings |
| **Main sidebar** | New **Dex HQ** nav item between Projects and Calendar · badge count of unread approvals |

Nothing deleted. Everything composed.

## 11. Data additions (schema sketch)

New tables required (migration IDs 057-061, sequenced after spec 04/05/06 allocations):

- `dex_sessions` — session_key, type (global/project/adhoc), project_id?, title, summary_text, created_at, last_active_at, archived
- `dex_messages` — session_id, role (ceo/dex/system), body, operation_json?, created_at
- `dex_project_notes` — project_id, content_md, updated_at (markdown notes auto-curated)
- `dex_global_notes` — content_md, updated_at (singleton row)

Plus `projects.dex_autonomy_mode` column (`manual`/`supervised`/`autonomous`/`continuous`, default `manual`).

Approvals use `notifications.actions_json` (spec 06) — **no separate `dex_approvals` table**.
Action ledger extends `audit_log` with new columns (spec 04 §3.1) — **no separate `dex_action_ledger` table**.

## 12. v1 checklist (must-ships)

- [x] `/dex` route with full three-column layout + responsive tabs on mobile
- [x] Pulse strip with 5 metrics + Sleep + STOP
- [x] Left rail: projects with mode dropdown, sessions sidebar
- [x] Chat with @mentions, /commands, toolbar, SSE streaming
- [x] Canvas with Activity / Approvals / Plan / History tabs
- [x] Session model: global + per-project auto + ad-hoc
- [x] Memory architecture + lazy summarisation at configurable threshold
- [x] Approvals queue (11 item types listed)
- [x] Escalation routing (hard / soft / info levels)
- [x] Heartbeat always-on with explicit Sleep only
- [x] Idle "Dex is watching" state
- [x] Dex Settings page with 10 tabs
- [x] Per-project Dex overrides in project settings
- [x] Existing-page integration hooks (project detail, calendar, proposals, credits, nav)
- [x] Nav item between Projects and Calendar with approvals badge

## 13. Deferred (Phase 2+)

- Voice input to Dex chat
- Inline sub-agent transcripts (currently link-out to ledger)
- Cross-CEO collaboration (multi-user Dex access)
- Dex "learning" UI — surfacing curated memory for review/edit
- Scheduled Dex reports (daily digest, weekly summary)

## 14. Non-goals (explicit cuts)

- Keyboard-heavy power user palette (Cmd+K)
- Multiple Dex personas (one Dex, many sub-agents)
- Generic chat capabilities — Dex HQ is Dex-only; standard `/chat` page stays for generic agent interaction
- File attachments in chat (files belong to projects)

## 15. Open items (not blocking lock-in)

- Final icon designs for sub-agents (names locked in spec 01)
- Exact visual for "↗ Dex reached out" badge
- Ad-hoc session archival lifecycle (when to auto-archive unused)
- Autocomplete UX polish for `@`/`/` triggers

_Locked 2026-04-14. Changes require a new version of this doc + migration planning._
