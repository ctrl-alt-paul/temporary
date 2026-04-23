# 001B-KICKOFF — QA auto-fix resolver wiring (Phase 2/3 completion)

**What this file is.** Session-start prompt for item #001b. Paste the block below into a new Claude Code session.

**Ceremony.** Full plan-mode cycle — resolver behaviour change affecting autonomous QA flows.

**Branch.** `system-audit` (local only).

**Why.** Phase 2 P2a shipped the nullable `projects.qa_block_mode` column + Phase 3a shipped the `reports_mode` resolver wiring. `qa_block_mode` still has no resolver wired — the Smoke preset's value (`auto_fix`) is inert. Until this ships, autonomous QA routing always falls through to pause-until-authority regardless of the preset.

---

## The prompt — copy-paste below this line

```
Starting #001b residual — full plan-mode cycle. QA auto-fix resolver wiring. Completes the Phase 2 → Phase 3 resolver story.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself. Audit your own diff for hardcoded business values.

THE SLICE TO PICK UP:

**#001b residual** — wire `qaBugRoutingService.routeQaRecommendation` (or successor) to consult `projects.qa_block_mode`. Mode values + behaviour:
- `NULL` / `pause_until_authority` (default) — current behaviour (pause + escalate unless authority grants `auto_run_qa_fixes`)
- `auto_fix` — materialiseQaFixes runs without waiting on authority (Smoke preset value)
- `ship_with_bugs` — ship regardless; log warnings; CEO gets summary notification
- `stop_and_alert` — hard stop + escalation regardless of authority

The Smoke preset already declares `qa_block_mode: 'auto_fix'`; this slice makes it fire.

Do not write any code until plan-mode is approved.

---

## STEP 1 — READ BEFORE PLANNING

1. `docs/audit/outstanding-work.md` — item 6.
2. `docs/audit/open-issues.md` — #001 + #001b history (long, read in full).
3. `docs/dex/phase-2-projects-settings/03-pills.md` — QA pill spec + `qa_block_mode` column intent.
4. `docs/dex/phase-2-projects-settings/07-phase-boundaries.md` — Phase-2 storage vs Phase-3 resolver split.

Code to read:
- `server/services/qaBugRoutingService.js` — full file (~633 lines; near cap, watch this). `routeQaRecommendation` + `materialiseQaFixes`.
- `server/services/stageSettings/approval.js` — L5a resolver pattern.
- `server/services/gateService.js:~100-160` — `afterStageAdvance` + how Phase 3a branched on `reports_mode`.
- `server/services/dex/workflowPresets.js` — how the Smoke preset sets `qa_block_mode`.
- `sqlite3 server/data/project-studio.db "SELECT id, qa_block_mode FROM projects;"` — current distribution.

Tests to read:
- `tests/qa-block-flow.test.ts` — 6 cases from L5.
- `tests/qa-bug-routing.test.ts` — 69 cases.

---

## STEP 2 — VERIFY ENVIRONMENT

- Branch `system-audit`.
- `sqlite3` confirms `projects.qa_block_mode` column exists (nullable TEXT, from migration 094).
- Service active.

---

## STEP 3 — INVESTIGATION

Questions:

1. **Which of the 4 modes are CEO-facing today?** Check `QaSection.tsx` in project settings panel. Confirm UI exposes all 4 or only a subset.
2. **Authority interaction.** `auto_fix` should bypass authority checks for QA routing but still respect `force_manual` on the stage approval_mode per L5a's hard-lock rule. Recommend: read `resolveExecutionContext` first; mirror its precedence.
3. **`ship_with_bugs` safety.** Does CEO definitely want a mode that ships known-broken code? Recommend: surface as CEO-inbox warning (Tier 3 severity), not silent ship. Flag for CEO confirmation before implementing.
4. **Test-coverage additions.** Each new mode path needs 2-3 cases minimum (happy path + edge). Total new tests probably 10-14.

End-to-end trace (must be in plan):
- Autonomous project · `qa_block_mode='auto_fix'` · QA recommends Fix Required → fix tasks materialise → run → re-test → project advances without CEO touch.
- Supervised project · `qa_block_mode='auto_fix'` · same recommendation → same behaviour (auto_fix is stronger than supervised default).
- Autonomous project · `qa_block_mode='stop_and_alert'` · same recommendation → pause + Telegram + chat escalation regardless of autonomy.

---

## STEP 4 — PLAN DOC

Write to `/home/paul/.claude/plans/001b-qa-block-mode-resolver.md`.

Sections per standard. Include: mode enum decision + test matrix + UI impact (QaSection may need extending to show all 4 modes).

Call `ExitPlanMode`.

---

## STEP 5 — EXECUTE

Commit prefix `fix(slice-001b):` for behaviour changes; `feat(slice-001b):` for new mode wiring.

Critical suites:
- `qa-block-flow`
- `qa-bug-routing`
- `qa-routing-scheduler`
- `stage-settings-resolver`
- `notification-phase-e`
- `e2e-smoke-service`

Smoke run on a fresh project with Smoke preset applied; force a QA fix_required; verify auto_fix path fires without CEO touch.

---

## Acceptance criteria

- `routeQaRecommendation` reads `projects.qa_block_mode` and branches.
- All 4 modes behave as specified.
- Authority + force_manual precedence preserved.
- `qa-block-flow` gains auto_fix-path test cases.
- Smoke run with `qa_block_mode='auto_fix'` completes without pause.
- No regression on default (NULL) behaviour.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-23. Delete after #001b ships._
