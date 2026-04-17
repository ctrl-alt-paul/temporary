# 10e — Pulse Strip

Top bar (56px) showing live Dex state. Always visible on Dex HQ page.

---

## 1. Component

**File:** `src/features/dex/components/PulseStrip.tsx`

Five metrics left-aligned, two controls right-aligned:

```
● 3 running · 2 approvals · Credits 78% · 1 failure · last check 15s ago    [⚙] [Sleep] [STOP]
```

---

## 2. Data source

**Hook:** `src/features/dex/hooks/useDexHeartbeat.ts`

Polls `GET /api/dex/heartbeat` every 5 seconds (reads `dex_settings['notification_poll_unread_sec']` for cadence). Returns:

```ts
interface HeartbeatState {
  last_check: string | null
  running_jobs: number
  pending_approvals: number
  failures_today: number
  active_projects: number
  active_monitors: number
  status: 'watching' | 'sleeping' | 'stopped' | 'starting'
}
```

Credits % comes from `GET /api/credits/summary` (existing credits page endpoint). Alternatively, add `credits_pct` to the heartbeat response in `heartbeatService.js` so the pulse strip needs only one poll. Recommended: extend heartbeat.

---

## 3. Metric items

| Item | Display | Click action |
|---|---|---|
| Running | `● {n} running` with green dot when > 0 | Navigate to `/calendar` with running filter |
| Approvals | `{n} approvals` with amber badge when > 0 | Switch canvas to Approvals tab |
| Credits | `Credits {pct}%` coloured by threshold (green < 70, amber 70-85, red > 85) | Navigate to `/credits` |
| Failures | `{n} failure{s} today` with red when > 0 | Filter activity feed to failed |
| Heartbeat | `last check {n}s ago` — ticks locally between polls | Hover tooltip: "{n} projects · {n} monitors · status" |

Heartbeat timestamp updates locally every second (counting up from `last_check`). Resets on each poll.

---

## 4. Sleep control

`[Sleep]` button opens a `ConfirmDialog` with duration picker:

- Options: 30m, 1h, 2h, 4h, overnight, until tomorrow, indefinite
- On confirm: `POST /api/dex/sleep` with `{ duration_minutes }` (existing endpoint)
- When sleeping: button changes to `[Wake]`, pulse strip shows sleep icon + remaining time
- Resume: click `[Wake]` → `POST /api/dex/wake` (existing endpoint)

---

## 5. STOP control

`[STOP]` button opens a `ConfirmDialog`:

- Text: "This will kill all running jobs and pause Dex everywhere. Are you sure?"
- On confirm: `POST /api/dex/invoke` with `{ tool: 'dex_stop', input: { mode: 'hard' }, ctx: { actor: 'ceo' } }`
- Button is always active (even during sleep — spec §6.3)
- When stopped: pulse strip shows red "STOPPED" state, all metrics greyed out except STOP

---

## 6. Settings gear

`[⚙]` icon navigates to `/dex/settings`.

_Last updated: 2026-04-16_
