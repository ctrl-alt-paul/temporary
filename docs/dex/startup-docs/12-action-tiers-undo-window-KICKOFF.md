# Step 12 · Action tiers + undo window — the four-tier action model

**Internal tag.** Phase 3 · B6.

**What this file is.** Copy-paste session starter for the four-tier action model + undo-window mechanism. Paste the block below into a new Claude Code session.

**Where this sits.** Last step of the Phase 3 UI rebuild. Depends on step 8 (CEO Inbox) because undo rows surface there.

**Ceremony.** Full plan-mode cycle — new table · dispatcher integration · per-tool metadata · autonomy-mode policy engine · UI hooks into Inbox.

**Branch.** `system-audit` (local only).

**Why.** Today every Dex action either just runs (silent) or blocks waiting for approval. No middle ground. This step ships the four-tier model — Auto / Announce-with-undo / Propose+Approve / Refuse+Escalate — plus the undo-window mechanism for Tier 2 actions. Autonomy mode shifts individual actions between tiers. Makes real autonomy usable without CEO decision fatigue.

---

## The prompt — copy-paste below this line

```
Starting step 12 · Action tiers + undo window (Phase 3 · B6). Full plan-mode cycle.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

Audit your own diff for hardcoded business values.

THE SLICE TO PICK UP:

**Phase 3 · B6 — Four-tier action model + undo-window plumbing.** Ships:
- New `undo_queue` table — `{id, action_id, revert_tool, revert_args_json, expires_at, project_id, consumed_at, consumed_reason}`.
- Per-tool metadata extension — every toolbelt tool declares `{tier, known_safe, revert_tool, undo_window_minutes, allowed_scopes, authority_action, danger_zone}`.
- Tier-dispatch logic in `toolbelt.invoke` — consults tier + autonomy mode + authority rules + danger-zone; routes action through correct path (auto / announce-with-undo / propose / refuse).
- Undo-window timer — background tick that flips `undo_queue.consumed_at` when `expires_at` passes.
- Undo execution path — CEO clicks Undo → dispatcher invokes `revert_tool(revert_args_json)` → marks consumed.
- Step 8's Inbox undo-window pill backs onto `undo_queue` rows with live countdown.
- Autonomy-shift policy — `manual` promotes T2→T3 · `autonomous` demotes known-safe T2→T1 · `continuous` demotes T3→T2 under budget threshold.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/dex/phase-3-ceo-chief/04-tiered-actions.md` — full spec · all 4 tiers · autonomy-shift table · undo-window mechanics · tool-metadata schema.
2. `docs/dex/phase-3-ceo-chief/wireframes/ceo-inbox.html` — visual for undo-window rows.

Code to read:
- `server/services/dex/toolbelt.js` — central dispatch point (single file, not a folder).
- `server/services/dex/toolRegistry/` — per-tool metadata; add tier fields. 20+ tool files under this folder.
- `server/services/dex/authorityService.js` — authority-cascade overlay.
- `server/services/dex/gates/dangerZoneGate.js` — danger-zone allowlist enforcement.
- `server/services/notificationDispatcher.js` — may integrate Tier-4 escalation emission.
- Phase B previous slice references (B2 Inbox) — undo-window pill binds to this table.

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- Steps 7 (Dex HQ) + 8 (Inbox) shipped — Inbox undo-pill consumes `undo_queue` rows.
- Service active.

---

## STEP 3 — INVESTIGATION

Resolve:

1. **Revert coverage per tool.** For every toolbelt tool currently registered, decide: does it have a natural revert? If yes, specify `revert_tool` + default `undo_window_minutes`. If no, tool stays T3 (no T2 eligibility). Recommend: audit each tool individually; default T3 until proven otherwise.

2. **Tier-shift policy implementation.** Where does the final-tier calculation live? Recommend: `server/services/tierDispatcher.js` — takes (tool_name, project_id, autonomy_mode) → returns final_tier + action-path.

3. **Revert-tool argument capture.** When T2 invocation completes, need to capture the "inverse" args. Recommend: each tool defines `capture_revert_args(input, result)` function that serialises them. Dispatcher invokes it post-execution.

4. **Expiry handling.** Background tick frequency · 30s? 60s? Recommend: 30s (user-perceivable; small DB load).

5. **Race: CEO clicks Undo while revert is in flight.** Lock by `consumed_at IS NULL` at consume time. Atomic UPDATE.

End-to-end trace:
- T1 (auto) — CEO in autonomous mode · Dex materialises orphan task · action runs silently · audit row written · no Inbox row.
- T2 (announce + undo) — CEO in autonomous mode · Dex pins engine override (known-safe) · action runs · `undo_queue` row written with 15-min window · Inbox row appears with countdown · CEO clicks Undo within window → revert fires · row consumed.
- T2 expiry — window passes without CEO action · tick flips row to consumed-expired · Inbox row dims to "recent activity."
- T3 (propose + approve) — CEO in autonomous mode · Dex wants to approve a large change-request · action DOESN'T run · proposal lands in Inbox · CEO approves → action fires.
- T4 (refuse + escalate) — CEO in autonomous mode · Dex tries to force-push main · authority check fails · action DOESN'T run · escalation fires to Inbox + Telegram.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/B6-action-tiers-undo.md`.

Standard sections. Emphasise: migration for `undo_queue` · per-tool metadata audit · tierDispatcher service · expiry tick · Inbox integration point.

Call `ExitPlanMode`.

---

## STEP 5 — EXECUTE

Commit prefix `feat(slice-b6):`.

Multiple commits:
1. Migration + `undo_queue` table.
2. Per-tool metadata extensions.
3. `tierDispatcher` service + integration.
4. Undo-window tick + revert execution.
5. Inbox undo-pill wiring (if not already done in B2).

Critical suites:
- NEW `tier-dispatcher.test.ts`
- NEW `undo-queue-expiry.test.ts`
- NEW `revert-execution.test.ts`
- `authority-service` (overlay preserved)
- `workflow-presets` (autonomy-mode shifts compose correctly)
- `e2e-smoke-service` (smoke uses autonomous mode; T2 behaviour correct)

Manual smoke: trigger each tier path · verify undo works · verify expiry works · verify revert failure surfaces.

---

## Acceptance criteria

- `undo_queue` table exists via migration.
- Every toolbelt tool has tier metadata declared.
- `tierDispatcher` correctly routes every action to final tier.
- Autonomy-mode shifts behave per spec (manual / supervised / autonomous / continuous).
- Undo within window reverts · after window the row is frozen.
- Inbox undo-pill displays live countdown · Undo button works · Keep button consumes.
- Authority + danger-zone overlay preserved.
- Critical suites green.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.

This is the last Phase 3 UI-rebuild slice. After B6 ships, update `docs/audit/outstanding-work.md` to mark Phase B complete and surface Phase C (capability upgrades) as the next queue.
```

---

_Kickoff created 2026-04-24. Delete after B6 ships._
