# Slice 04 — Credits forecast + retention (§11-B)

**Status:** pending
**Depends on:** nothing (independent). Unblocks: accurate §09 planner cost estimates, future §5.7 budget-throttle-triggered proposal.
**Estimated size:** medium (1 day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/11-credits-attribution.md` — full spec. Slice scope = §4 Retention + §5.2 `creditsForecastService.projectAt()` + §6 Calendar planner integration. Do NOT try to ship the full §11 in this slice (it also includes §2 per-project attribution and §3 dispatch-time attribution which are separate concerns).
- `docs/dex/phase-e/09-calendar-intelligence.md` §7 — budget/credits signals the planner currently ignores.
- `docs/dex/phase-e/03-tier-resolution.md` §4 signal 11 — credits signal inputs to the tier resolver. Don't break this.
- `docs/agent-references/ps-db-schema.md`, `coding-standards.md`.

## 2. Opening prompt

> Slice 4 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-04-credits.md` in full, then
> `docs/dex/phase-e/11-credits-attribution.md` §4–§6.
> Verify branch + service state.
> Research first: `server/services/creditsForecastService.js` already exists
> with `computeForecast`, `latestSnapshot`, `listCurrent`, `listHistory` —
> confirm what signatures are present before extending.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

## 4. What's shipped (context)

- `creditsForecastService.js` — linear forecast + velocity; reads `credits_snapshots`.
- `creditsSnapshotWriter.js` — 5-min poller.
- `credits_snapshots` table (10 columns, verified 2026-04-18) — per-provider 5-min history.
- `dex_settings.credits_snapshot_cadence_min` — cadence knob.
- §09 planner currently does NOT consult forecast — runs blind (noted in START-HERE-TOMORROW).

## 5. What this slice ships — acceptance criteria

- [ ] New migration: `credits_daily` rollup table per spec §4 (columns: `date`, `provider`, `avg_utilization_pct`, `min_utilization_pct`, `max_utilization_pct`, `total_cost_usd`, `snapshots_counted`; PK `(date, provider)`).
- [ ] `dex_settings.credits_snapshot_retention_days` is already seeded at 90 (verified 2026-04-18). No action needed beyond verifying the summariser reads it.
- [ ] New service method `creditsForecastService.summariseDailyIntoRollup()` — reads yesterday's snapshots, upserts into `credits_daily`, optionally deletes snapshots older than retention. Idempotent per date+provider.
- [ ] Nightly scheduler hook: `credits_daily` summariser runs once per day (read existing scheduler patterns — **research first**: `grep -rn "scheduled_at\|cron\|daily" server/services/schedulerService.js server/services/dex/heartbeatService.js` to find the right wiring point).
- [ ] New service method `creditsForecastService.projectAt(provider, atIso, windowLabel?)` — returns `{projected_utilization_pct, confidence, resets_in_window}` at the given time. Uses recent high-resolution snapshots when within 90 days, falls back to `credits_daily` + velocity for older lookups.
- [ ] `draftPlanBuilder` / `scheduleMathService` consults `projectAt(provider, task.scheduled_at)` for every scheduled plan task. Flag tasks whose credits forecast is ≤15% remaining as risks (in the `risks[]` array the renderer already shows).
- [ ] Tests added.
- [ ] Typecheck clean; service boots clean; summariser job idempotent across multiple runs.
- [ ] CEO confirms: propose a scheduled plan; renderer shows credits-pressure risks where applicable.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_credits_daily_rollup.sql` (new) — table + seed retention setting.
- `server/services/creditsForecastService.js` — add `projectAt(provider, atIso, windowLabel?)` + `summariseDailyIntoRollup()`. Preserve the existing `computeForecast` / `latestSnapshot` / `listCurrent` / `listHistory` exports.
- `server/services/schedulerService.js` OR `server/services/dex/heartbeatService.js` (research first — determine which owns daily jobs) — schedule the summariser.
- `server/services/dex/draftPlanBuilder.js` — in `buildPlanTask` / risks aggregation, consult `projectAt` when the task has a `scheduled_at` set. Add a risk entry when forecast ≤15%.

### Migrations
- `server/db/migrations/0NN_credits_daily_rollup.sql`

### Tests
- `tests/credits-forecast-project-at.test.ts` (new) — `projectAt` correctness: recent snapshot path, falls back to `credits_daily` when old, handles zero-sample provider.
- `tests/credits-daily-summariser.test.ts` (new) — idempotent, correctly computes avg/min/max, deletes past-retention rows only.
- `tests/draft-plan-builder.test.ts` — extend with: scheduled task at future time, mock forecast returns 95%, risks array contains a credits-pressure entry.

## 7. Tests to add

Run individually.

- `tests/credits-forecast-project-at.test.ts`
- `tests/credits-daily-summariser.test.ts`
- Extended `tests/draft-plan-builder.test.ts`

## 8. Known gotchas + research-first items

- **Research first:** `computeForecast` already takes a `provider` + optional `windowLabel`. Understand its inputs before adding `projectAt` — it may need to be built on top of `computeForecast` (velocity × time delta) rather than a whole new implementation.
- **Research first:** find the existing daily-job pattern. `grep -rn "daily_digest\|digest_time" server/services/` finds `dailyDigestService.js` or similar — that gives you the daily-job wiring template.
- **Spec §11 is bigger than this slice.** Don't ship §2 (per-project attribution — `projects.total_cost_usd` + cost_updated_at columns), §3 (dispatch-time attribution), or §7 (budget-gate integration). Those are follow-on work; if you do them here you blow the scope.
- **Retention deletion is opt-in.** Spec says "optionally delete snapshots older than retention". Make deletion a separate function call that the summariser invokes only when `credits_snapshot_retention_days > 0`. Allows CEO to disable.
- **Forecast confidence labelling.** Keep the `confidence: 'low' | 'medium' | 'high'` string that `computeForecast` already returns. Don't reinvent.
- **Don't silently modify `credits_snapshots` schema.** The existing cadence writer depends on it. Only add the new `credits_daily` table.
- **Time-zone handling for `date` column in `credits_daily`.** Use UTC dates (`YYYY-MM-DD` from `strftime('%Y-%m-%d', 'now')`). Anything else will cause drift against the snapshot timestamps which are UTC.
