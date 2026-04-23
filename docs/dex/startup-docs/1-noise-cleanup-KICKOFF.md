# Step 1 · Noise cleanup — publish tool + notification fixes + smoke hygiene

**Internal tag.** L9 bundle.

**What this file is.** Copy-paste session starter for **step 1 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** FIRST step. Small, low-risk, stops daily noise. Gets subsequent steps running in a quieter environment. Closes four bugs (#003 publish tool · #004 global Telegram row · #019 chain-paused chat dupe · #020 smoke autonomy drift) + flips two already-fixed-in-code issue statuses.

**Ceremony.** Full plan-mode cycle — multiple services touched, new toolbelt tool registered, new notification rule, behaviour change on existing notification dispatcher.

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting L9 bundle — full plan-mode cycle. Notification + publish + smoke hygiene.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check. Reports in plain English, numbered questions, recommendations per question, concrete examples for abstract claims. Audit your own diff for hardcoded business values before every commit — if a threshold, cadence, retention window, or user-facing copy-number isn't in `dex_settings` with a UI surface, it's a defect.

THE SLICE TO PICK UP:

**L9** — four correctness + noise fixes bundled, plus doc flips for two stale status rows (already flipped in docs as of commit `67c666a` 2026-04-23 — verify).

1. **#003** — register `publish_static_site` toolbelt tool. Replace `here.now` CLI shell-out in wireframe + launch playbooks. UI stub already reserved on ProjectSettingsPanel Integrations pill (`IntegrationsSection.tsx:88`).
2. **#004** — delete the global `notification_preferences` row that forces Telegram on every event. Per-event rows + per-project prefs (A2 path, P2a) already consume correctly; the global row is legacy noise.
3. **#019** — collapse `PLAN_CHAIN_PAUSED` chat duplication. Today `chainFailureService.emitChainPaused` posts a dex-role rich brief AND the notification rule's `chat:true` fires `deliverChat` which posts an assistant-role template. Pick one surface: recommend dex-role brief wins (it has alternatives + actions); strip `chat:true` from the `plan.chain_paused` NOTIFICATION_RULES entry.
4. **#020** — `seedSmokeProject` hardcodes `dex_autonomy_mode='supervised'` at `e2eSmokeService.js:116`; the Smoke workflow preset in `dex_settings.workflow_presets` declares `autonomy: 'autonomous'`. Align the harness to pull from the preset rather than hardcode.

Do not write any code, run any test, or make any commit until plan-mode is approved. Per-concern commits only. Never bundle multiple acceptance criteria into one commit.

---

## STEP 1 — READ BEFORE PLANNING

Session context:
1. `docs/audit/outstanding-work.md` — living tracker; L9 is item 3.
2. `docs/audit/backlog-refresh-2026-04-23.md` — full context on why each bug was flagged.
3. `docs/audit/open-issues.md` — entries #003, #004, #019 (line ~850ish), #020 for full blast-radius notes.

Code entry points (grep before citing):
- `server/services/dex/chainFailureService.js:39` — `emitChainPaused` function start; read through ~line 115 (where the dex-role `sessionService.addMessage(session.id, { role: 'dex', body, … })` fires at line ~90).
- `server/services/notificationDispatcher.js` — `plan.chain_paused` rule in NOTIFICATION_RULES (grep it); `deliverChat` function; `resolvePreference` at line 301.
- `server/services/notifications/templates.js` — `chain_paused` / `plan.chain_paused` template.
- `server/services/dex/e2eSmokeService.js:116` — `projectRepo.updateField(project.id, 'dex_autonomy_mode', 'supervised')` — the hardcode to replace.
- `server/services/dex/toolRegistry/` — folder for the new `publish_static_site` tool; inspect `post_message` or another existing tool for the registration pattern; `index.js` is the barrel.
- `src/features/project/settings/sections/IntegrationsSection.tsx:88` — the UI stub already references `publish_static_site` by name (placeholder copy).
- `sqlite3 server/data/project-studio.db ".schema notification_preferences"` — confirm row structure.
- `sqlite3 server/data/project-studio.db "SELECT scope, project_id, event_type, channels_json FROM notification_preferences WHERE scope='global';"` — confirm the catch-all row + its channels_json.

Phase 3 context (may touch preset mechanics):
- `docs/dex/phase-3-ceo-chief/00-index.md`
- `docs/dex/phase-3-ceo-chief/07-implementation-phasing.md` — L9 is Phase A item 1.

---

## STEP 2 — VERIFY ENVIRONMENT

- `git branch --show-current` must return `system-audit`.
- `git log --oneline -5` — tip commit should show the 3 docs commits from 2026-04-23 (`0ace2aa`, `67c666a`, `b46111a`).
- `systemctl --user is-active mission-control-dev.service` — should be active.

---

## STEP 3 — INVESTIGATION (before writing the plan file)

For #003:
- Grep `here\.now` across `server/prompts/`, `docs/project-studio/playbooks/`, `server/services/` — list every caller.
- Check `server/services/dex/toolRegistry/index.js` for tool-registration pattern; match sibling tools (e.g. `post_message`).
- Decide: HTTP API vs SDK vs wrapped CLI. Recommend HTTP to the here.now-compatible backend (no shell-out at all).

For #004:
- `sqlite3 server/data/project-studio.db "SELECT id, scope, project_id, event_type, channels_json FROM notification_preferences;"` — confirm current rows + which one is the catch-all.
- Trace `notificationDispatcher.resolvePreference(...)` fall-through logic at `notificationDispatcher.js:301`.
- **Seed source.** `server/db/migrations/068_notification_preferences.sql:19-21` seeds the global row `{"app":true,"telegram":true}`. Delete at runtime alone is insufficient — a fresh install would re-seed. Options:
  1. New migration (095+) that deletes the row.
  2. Modify migration 068 seed to `{"app":true,"telegram":false}` + deletion migration for existing DBs.
  3. Keep the row but change `notificationDispatcher.resolvePreference` to NOT fall back to the global row — let per-event rule defaults win.
  Recommend option 3 — preserves the row for future opt-in semantics, changes code behaviour only.
- Verify no existing code DEPENDS on the global catch-all. Grep `scope='global'` in `server/` excluding tests + migrations.

For #019:
- Confirm `notificationDispatcher` rules map — `plan.chain_paused` entry with `chat: true`.
- Verify `deliverChat` is the code path fired.
- Confirm `chainFailureService.emitChainPaused` posts via `sessionService.addMessage` with `role: 'dex'`.
- Recommend: strip `chat: true` from the rule. Keep `app + telegram`. Dex-role brief is the single chat surface.

For #020:
- Read `dex_settings.workflow_presets` row for Smoke preset autonomy value.
- `e2eSmokeService.js:113-120` — current hardcode.
- Decide: read the preset at seed time; fall back to `supervised` only if preset lookup fails.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/L9-bundle.md` (or similarly named — overwrite any stale prior plan).

Required sections per handoff-2026-04-21.md per-slice workflow:
- Context + why now
- Slice outputs (numbered)
- Code shape (per-fix sub-sections with diff-level detail)
- Pre-change verification (every claim must have a file:line citation)
- End-to-end flow trace for each of the 4 fixes
- Post-change verification (tests to add/update, critical suites to run)
- Critical files to modify
- Risk + blast radius (each fix independent but interacting)
- Known limitations
- Commit + branch hygiene (4 commits minimum, one per fix)
- Post-commit self-check

Call `ExitPlanMode` to present for CEO approval. CEO may refine via Ultraplan; apply refinements + re-present. No code until approval.

---

## STEP 5 — EXECUTE

One commit per fix (minimum 4 commits). Commit prefix `fix(slice-l9):` for each.

Critical test suites to run one-at-a-time per `system-audit` rule (stop PS first with `systemctl --user stop mission-control-dev.service`):
- `notification-phase-e`
- `chain-failure-service`
- `dex-chain-failure-tools`
- `workflow-presets`
- `e2e-smoke-service`
- whatever new test suite you add for `publish_static_site`

`npx tsc --noEmit` must be clean after each substantive change.

---

## Acceptance criteria

- `publish_static_site` tool registered + invokable via toolbelt; sample playbook updated.
- `notification_preferences` global catch-all row removed; no production path still reads it as fallback.
- `plan.chain_paused` produces ONE chat message (dex-role brief with alternatives), not two.
- `seedSmokeProject` pulls autonomy from the Smoke preset; no hardcoded `supervised` string.
- `notification-phase-e` + `chain-failure-service` + `e2e-smoke-service` suites green after changes.
- No production regressions detected on a manual smoke run.

---

## Non-negotiable rules

- Full workflow in `docs/audit/handoff-2026-04-21.md` "Per-slice workflow" — every claim file:line cited; pre-change verification mandatory; self-check after every commit.
- No `--force`, no `--no-verify`, no hooks skipped.
- Commits stay local on `system-audit` until CEO explicitly ships.
- No TODO/FIXME/XXX/HACK in code. Every issue found mid-slice → `docs/audit/open-issues.md` entry.
- After ship, update `docs/audit/outstanding-work.md` to mark L9 complete + flip any resolved open-issues.
```

---

_Kickoff created 2026-04-23 as part of the post-backlog-audit session. Delete after L9 ships._
