# Phase E §07 — UI Parity

**Status:** Draft (2026-04-17)
**Scope:** Close the mobile/desktop parity gaps identified in the Gloworm audit — mobile engine/model selector, per-message stats matching chat page patterns, last-session persistence, task card engine/model display, shared time formatter consolidation. Small diffs, measurable impact.

---

## 1. Problems found

| Gap | File:line | Today |
|---|---|---|
| Mobile engine/model selector hidden | `src/features/dex/components/ChatPanel.tsx:169` | `session && isDesktop` gate |
| Per-message stats sparse vs. chat page | `ChatPanel.tsx:329-337` (`DexMessageBubble`) | cost + engine only; chat page `AssistantMessageStats.tsx` shows agent + tokens + context % + model |
| Last-session not persisted | `src/features/dex/hooks/useDexSessions.ts:18-49` | `useState<string|null>(null)`, no storage |
| Task card lacks engine/model | `src/features/tasks/TasksPage.tsx:50-115` | Title/priority/stage only |
| Shared formatter doesn't respect timezone | `src/services/dateTimeFormat.ts:9,28` | Hard-coded `en-AU`, no tz param |
| Activity uses custom `timeAgo` | `ActivityTab.tsx:41-47` | Bypasses shared formatter |
| Approvals uses custom `timeAgo` | `ApprovalsTab.tsx:64-70` | Same |
| Toast bypasses shared formatter | `NotificationToast.tsx:76` | Browser default locale |

## 2. Mobile engine/model selector

`ChatPanel.tsx:169` currently:

```tsx
{session && isDesktop && (
  <div className="engine-model-selectors">
    {/* two dropdowns */}
  </div>
)}
```

Fix: render on mobile too, in a compact form.

```tsx
{session && (
  <div className={cn(
    "engine-model-selectors",
    isDesktop ? "desktop-layout" : "mobile-compact"
  )}>
    <EngineSelect value={session.engine} onChange={...} compact={!isDesktop} />
    <ModelSelect value={session.model} onChange={...} compact={!isDesktop} />
  </div>
)}
```

Mobile compact: icon-only trigger opens a bottom sheet with engine+model pickers. Preserves vertical space; engineers can still change during a chat session.

## 3. Per-message stats (parity with Project Chat)

Current `DexMessageBubble` at `ChatPanel.tsx:303-341` shows only cost + engine + time for non-CEO messages.

Project Chat's `AssistantMessageStats.tsx` renders: agent display name, time, input tokens (↑), output tokens (↓), context %, model badge.

Pattern to adopt (shared component):

```tsx
// src/components/chat/MessageStats.tsx (new shared)
export function MessageStats({ meta }: { meta: MessageMeta }) {
  return (
    <div className="message-stats">
      <span>{meta.agent_display_name ?? meta.engine}</span>
      <span>·</span>
      <FormattedTime iso={meta.created_at} />
      {meta.tokens_input  && <span>↑ {meta.tokens_input}</span>}
      {meta.tokens_output && <span>↓ {meta.tokens_output}</span>}
      {meta.context_pct   && <span>ctx {meta.context_pct}%</span>}
      {meta.model         && <ModelBadge model={meta.model} />}
      {meta.cost_usd      && <span>${meta.cost_usd.toFixed(4)}</span>}
    </div>
  )
}
```

Replace both `AssistantMessageStats` and the inline stats in `DexMessageBubble` with this component. Dex HQ and Project Chat then render identically.

Data shape: Dex messages already store `meta_json` with `cost`, `usage` (input/output/cache). Need to compute `context_pct` from `usage` at ingestion or server-side.

## 4. Last-session persistence

Current `useDexSessions.ts:18`:

```ts
const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
```

Nothing persisted. Navigate away + back → default (first) session.

Fix: two-layer persistence with clean precedence.

```ts
// on init, prefer:
//   1. URL query param `?session=<id>` (explicit CEO intent)
//   2. localStorage `dex.last_session_id` (last-active)
//   3. server's most-recently-touched session (last_active_at DESC)
//   4. fallback: global session

const initialId = useMemo(() => {
  const qp = new URLSearchParams(location.search).get('session')
  if (qp && sessions.find(s => s.id === qp)) return qp
  const stored = localStorage.getItem('dex.last_session_id')
  if (stored && sessions.find(s => s.id === stored)) return stored
  const mostRecent = [...sessions].sort((a,b) => 
    (b.last_active_at ?? '').localeCompare(a.last_active_at ?? '')
  )[0]
  return mostRecent?.id ?? globalSession?.id ?? null
}, [sessions])
```

Write-through on change:

```ts
useEffect(() => {
  if (activeSessionId) {
    localStorage.setItem('dex.last_session_id', activeSessionId)
  }
}, [activeSessionId])
```

Server already sorts sessions by `last_active_at DESC` (`sessionService.js:36`); the frontend just needs to use it. Two-line read + two-line write.

## 5. Task card: engine/model display

(Cross-reference §05 §7.) Every task card gets a decision chip:

```
┌─ <title> ─────────────────────── [●●○ priority] ┐
│ <description truncated>                          │
│ [<specialist>] [tier-<N>] [<engine>] $<cost> [?] │
└──────────────────────────────────────────────────┘
```

If the task ran on a **fallback** (per §03 §7.2), the chip adds a small `↙ fallback` badge next to the engine name and the tooltip explains why (primary unavailable, provider, credits at decision time).

`[?]` opens the decision drawer. Data read from latest `task_run_attempts.decision_json` via new endpoint `GET /api/tasks/:id/latest-decision`.

Handle empty state (task never run yet): show `[<proposed-specialist>] [tier-<n>?] [est $<cost>]` — speculative, based on `plan_project_schedule` if a DraftPlan exists, or `—` if no plan.

### 5.1 Decision drawer — fallback details

When opened for a task that ran on fallback, the drawer includes a dedicated block:

```
Tier 1 — FALLBACK used
  Primary (unavailable):  claude-code / sonnet
    Reason:               Anthropic credits at 2% (< warn threshold)
  Fallback (ran):         codex / gpt-5
  Credits at decision:    openai 88% · anthropic 2% · cursor 100%
  Alternative rejected:   dropping to tier 2 (would breach quality floor)
```

Same component used whether called from task card, Dex HQ Activity feed, or project detail.

## 6. Settings → Agents page: tier grid editor

Each specialist row (Knox, Nova, Stitch, Stride, Rift, Echo, Dex) expands to show a 3×2 grid — one row per tier, two cells (primary + optional fallback):

```
Stride (engineering)                              Default tier: [2 ▾]  Save

  Tier 1  (premium)     Primary: [claude-code ▾] [sonnet ▾]
                       Fallback: [codex ▾]       [gpt-5 ▾]    [×]

  Tier 2  (mid)         Primary: [claude-code ▾] [haiku ▾]
                       Fallback: [codex ▾]       [gpt-5-mini ▾] [×]

  Tier 3  (cheap)       Primary: [openclaw ▾]    [main ▾]
                       Fallback: [+ add fallback]

  Floor per task type
    scaffolding  [3 ▾]    feature     [2 ▾]    integration [2 ▾]
    readme       [3 ▾]    launch      [3 ▾]    assessment  [3 ▾]
```

Rules:
- Each tier has exactly one primary (required) + at most one fallback (optional — the `[×]` clears it).
- Engine dropdown drives model dropdown options (existing pattern from ProjectChatPage).
- Save writes to `agent_config.tiers_json` + `min_viable_tier_json` + `default_tier`.
- Read-only for specialists where CEO hasn't customised (shows defaults loaded from seed).

## 7. Shared time formatter consolidation

### 6.1 Parameterise `dateTimeFormat.ts`

```ts
// before
const APP_LOCALE = 'en-AU'
const timeOptions = { hour: 'numeric', minute: '2-digit', hour12: true }

// after
const APP_LOCALE = 'en-AU'
let runtimeTimezone: string | null = null  // set once from settings on app boot

export function configureFormatter({ timezone }: { timezone: string }) {
  runtimeTimezone = timezone
}

function withTz(options: Intl.DateTimeFormatOptions) {
  return runtimeTimezone ? { ...options, timeZone: runtimeTimezone } : options
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(APP_LOCALE, withTz({
    hour: 'numeric', minute: '2-digit', hour12: true
  }))
}
// similarly formatDate, formatDateTime, etc.
```

Boot: app reads `dex_settings.default_timezone` (default `Australia/Brisbane`) on startup; calls `configureFormatter({ timezone })`.

### 6.2 Kill bypass sites

- `ActivityTab.tsx:41-47` — delete `timeAgo`; import shared `formatRelativeTime` (new helper) + `formatDateTime` for hover tooltip.
- `ApprovalsTab.tsx:64-70` — same.
- `NotificationToast.tsx:76` — replace `toLocaleTimeString([], {...})` with `formatTime(iso)`.

New helper `formatRelativeTime(iso)` returns `2m ago`/`3h ago`/`5d ago` — does NOT include tz because it's relative; but when it rolls over to absolute (>7d), uses tz-aware `formatDate`.

### 6.3 Consolidate timezone settings

(Cross-reference §05 §8.) Migration 076 drops `dex_settings.daily_digest_timezone`. `default_timezone` is canonical for all time rendering AND digest scheduling.

## 8. Project-details page: engine/model preview

(Cross-reference §02 §2.5.) Before a manual run, CEO sees what will happen.

- **"Run task" button** → on hover/focus, tooltip: `Will run on cursor/composer-2 (stage:build override)`. On click, confirm modal if engine is non-default: `"Confirm run on cursor/composer-2. Est $<x>. Proceed?"`
- **"Start pipeline" button** → preview modal lists tasks in order with their resolved engine/model.
- Both use the new `GET /api/tasks/:id/resolved-engine` and `GET /api/projects/:id/pipeline-preview` endpoints (from §02 §5).

## 9. Mobile layout notes

- ChatPanel header on mobile keeps: title (left), session switch (icon), engine/model (icon opens sheet), "…" overflow for advanced options.
- Fit constraint: header height ≤ 56px on mobile; engine/model dropdown opens below header as a sheet, not inline.
- Per-message stats on mobile: collapse to single row with essentials — agent + time + cost. Tap message to expand for tokens/context/model badge.

## 10. Dex HQ sidebar: judgment log link

(Cross-reference §05 §7.4.) New sidebar entry between Activity and Plan:

```
Activity
Approvals
Plan
History
──── (divider)
Judgment log    ← new
Credits         ← Phase E §11 surface
```

Links to a page-level feed of decision records + CEO overrides + vetoes. Entries show one-liners with chips indicating judgment type:

```
12:03  Rift · QA task on project X             [tier-2] [primary]
12:05  Stride · integration on project Y       [tier-1] [↙ fallback]  ← Anthropic at 2%, used codex/gpt-5
12:14  Stride · build on project Y             [tier-2] [veto]        ← quality floor lifted to tier-1
12:20  Nova · wireframe on project Z           [tier-2] [primary]
```

Click any row for the full decision drawer (same component as task card `[?]`). Fallback-used events surface prominently so you can spot provider-outage patterns (e.g. "Anthropic fallback 4× today — top up or raise budget cap?").

## 11. Accessibility & keyboard

No regressions. Preserve existing `T` / `Esc` shortcuts on calendar; no new keyboard shortcuts in Phase E.

## 12. Acceptance checks

Phase E §07 is done when:

1. Mobile Dex HQ shows engine/model selector (compact).
2. Dex HQ and Project Chat render message stats from a shared component.
3. Navigating away from Dex HQ and returning lands on the last-active session.
4. Task cards show specialist + tier + engine + cost; clicking `?` opens the decision drawer.
5. Fallback-used tasks show `↙ fallback` badge on card and full primary/fallback/reason block in drawer.
6. Settings → Agents page renders 3×2 tier grid (primary + optional fallback) per specialist; save persists to `agent_config`.
7. Toast, activity, approvals all format times via shared `dateTimeFormat` respecting `default_timezone`.
8. `daily_digest_timezone` no longer exists; digest reads `default_timezone`.
9. Pipeline-start preview modal works; Run-task confirms non-default engine before executing.
10. Judgment log link present in Dex HQ sidebar; entries show `[primary]`/`[↙ fallback]`/`[veto]` chips.

## 13. Resolved decisions

- **One shared `MessageStats` component** — DRY between Dex HQ and Project Chat.
- **Three-tier persistence for last session**: URL → localStorage → server ranking → fallback.
- **Decision chip on task card is compact**; drawer for full detail.
- **`dateTimeFormat` reads timezone at boot + exposes `configureFormatter`** for runtime changes.
- **Mobile engine/model is icon + bottom sheet**, not a hidden/shown toggle — always accessible.

_Last updated: 2026-04-17_
