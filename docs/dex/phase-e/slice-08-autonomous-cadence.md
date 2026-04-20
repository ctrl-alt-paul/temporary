# Slice 08 — Autonomous cadence monitor (§10 §5.5)

**Status:** pending
**Depends on:** slice 5 (`review_project`) AND slice 7 (`audit_ps`) — cadence fires those tools on schedule.
**Estimated size:** small (half day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/10-dex-proposals.md` §5.5 — cadence behaviour + the two dex_settings knobs.
- `docs/dex/08f-must-build-endpoints.md` — monitor infrastructure from Phase B.
- `docs/dex/phase-e/08-monitor-hygiene.md` — Phase E monitor rules (system monitors per project, fires_on semantics).
- `docs/agent-references/coding-standards.md`.

## 2. Opening prompt

> Slice 8 on branch `phase-e-dex-intelligence`.
> Prereqs: slice 5 + slice 7 MUST be shipped. Confirm: are
> `review_project` and `audit_ps` tools registered?
> `curl -s http://localhost:9091/api/dex/tools | jq -r '.tools[].name' | grep -E 'review_project|audit_ps'` — you should see both.
> If not, stop and pick up the missing slice first.
> Read `docs/dex/phase-e/slice-08-autonomous-cadence.md` in full + §5.5 of the dex-proposals spec.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

General: cadence monitors are the path to notification storms. Pay attention to bundling (§05 §4) + the existing stalled_task / task_failure fire-count lessons (the stalled_task monitor previously fired 9× in 4 min for one task due to a date-format bug — see slice 1 history). Don't recreate that shape of bug.

## 4. What's shipped (context)

- `dex_monitors` table exists (migration 066).
- `monitorService` exposes `create`, `list`, `cancel`, `tick` (verify).
- Seed monitor kinds: `task_failure`, `stalled_task`, `gate_ready`, `project_completion`. Paths established.

## 5. What this slice ships — acceptance criteria

- [ ] Two new `dex_settings` keys seeded:
  - `auto_review_cadence_days` (default `0` = disabled)
  - `auto_ps_audit_cadence_days` (default `7`)
- [ ] `monitorService` accepts two new monitor kinds: `auto_review_cadence` and `auto_ps_audit_cadence`. Evaluated in `monitorService.tick()` / scheduler / heartbeat (pick the correct owner — **research first**).
- [ ] When `auto_review_cadence_days > 0` AND last fire for this monitor was ≥ N days ago: the monitor invokes `review_project` for the N most-recently-maintained projects (N = the settings value — so setting=3 means review 3 projects per cycle). **Research first:** define "most-recently-maintained" — likely `projects WHERE stage='maintain' ORDER BY updated_at DESC`.
- [ ] When `auto_ps_audit_cadence_days > 0` AND last fire ≥ N days ago: invoke `audit_ps`.
- [ ] Monitors have `fires_on='every_match'` bounded by `last_fired_at` check — do NOT re-fire on every tick.
- [ ] Proposal bundling: proposals filed by cadence monitors go to Proposals tab normally; no per-proposal notification. Instead a weekly digest line summarises ("Dex filed N review-proposals this week"). Bundling happens via the existing `notification_bundle_window_min` setting — confirm the dispatcher handles it without extra code.
- [ ] Tests added.
- [ ] Typecheck clean; service boots; monitor ticks don't fire twice in succession.
- [ ] CEO confirms: sets `auto_ps_audit_cadence_days=1`, waits overnight or manually advances `last_fired_at`, sees an `audit_ps` run produce proposals.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_cadence_settings.sql` (new, small) — seed the two settings keys.
- `server/services/dex/monitorService.js` — add `auto_review_cadence` and `auto_ps_audit_cadence` kinds. Each implements an eval function that checks `now - last_fired_at >= cadence_days` then invokes the relevant tool.
- `server/services/dex/toolRegistry/...` — no changes; monitors invoke tools that already exist post-slice-5/7.
- `server/services/dex/heartbeatService.js` — at reconcile time, ensure the two cadence monitors exist globally (no project_id) if the corresponding cadence setting > 0. Remove them when set back to 0.

### Tests
- `tests/cadence-monitor.test.ts` (new) — eval returns true when due; false when not due; invokes the right tool; updates last_fired_at.

## 7. Tests to add

Run individually.

- `tests/cadence-monitor.test.ts`

Manual verification: set cadence to 0.001 days (to force immediate fire via SQL; don't ship that value — use a test script).

## 8. Known gotchas + research-first items

- **Research first:** monitor eval ownership. Does `monitorService.tick()` run the evals, or is it split between `heartbeatService.slowTick` and `schedulerService.tick`? `grep -n "tick\(\)\|monitorService" server/services/dex/`. Pick the right owner before adding new kinds.
- **Research first:** how cadence monitors are SEEDED. Option A: heartbeat reconcile creates/deletes them on settings change. Option B: a settings-change observer. Option A is lower-overhead — follow heartbeat's existing "system_monitors" reconcile pattern (see `heartbeatService.reconcileSystemMonitors` or similar).
- **Race condition.** If the cadence fires while a CEO-invoked `audit_ps` is still running, they'd both write proposals for the same findings. Acquire a soft lock: before firing, check if a proposal with the same source was filed in the last hour — if yes, skip this cycle.
- **Proposal storm prevention.** If a cadence fire generates 50+ proposals (e.g., new PS bugs introduced), the CEO will be overwhelmed. Cap per-cycle at 10 proposals; flag "truncated" in the summary. `dex_settings.cadence_proposal_cap` (default 10).
- **Cadence = 0 disables.** Both settings default 0 per spec. Make sure heartbeat reconcile CANCELS a cadence monitor when the setting goes from >0 to 0.
- **"N most-recently-maintained projects".** Confirm this interpretation with CEO if unclear — default is `stage='maintain' ORDER BY updated_at DESC LIMIT N`. Alternatives: "projects with recent audit activity", "projects CEO opened in the last month". The spec uses the updated_at interpretation.
- **Don't ship slice 5.7** (budget-throttle-triggered proposals) in this slice. That's a separate auto-proposal path.
