# Step 4 · QA auto-fix wiring — make the QA block setting actually work

**Internal tag.** #001b residual.

**What this file is.** Copy-paste session starter for **step 4 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** Completes the Phase 2 → Phase 3 settings chain. Phase 2 shipped the `qa_block_mode` column on projects (stored but inert); this step makes it actually drive behaviour.

**Why.** When QA reports "Fix Required" today, Dex always pauses and waits for CEO authority — regardless of what you've set on the project. The Smoke preset declares `qa_block_mode='auto_fix'` but nothing reads it. This step wires the resolver so autonomous runs with auto-fix can handle QA-found bugs without interrupting you.

**Ceremony.** Full plan-mode cycle — resolver behaviour change affecting autonomous QA flows.

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting #001b residual — full plan-mode cycle. QA auto-fix resolver wiring. Completes the Phase 2 → Phase 3 resolver story.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself. Audit your own diff for hardcoded business values.

THE SLICE TO PICK UP:

**#001b residual** — wire `qaBugRoutingService.routeQaRecommendation` (or successor) to consult `projects.qa_block_mode`. Mode values per Phase 2 locked design (only 2 values; verify in `docs/dex/phase-2-projects-settings/07-phase-boundaries.md` + `03-pills.md`):
- `NULL` / `pause_until_authority` (default) — current L5 behaviour: pause + escalate unless authority grants `auto_run_qa_fixes`.
- `auto_fix` — skip the authority gate; `materialiseQaFixes` runs immediately (fix tasks + re-test task). Smoke preset value.

The Smoke preset already declares `qa_block_mode: 'auto_fix'`; this slice makes it fire. UI in `src/features/project/settings/sections/QaSection.tsx` already surfaces both modes in the dropdown (today it's stored but inert — banner says "Phase 3 pending").

**Out of scope.** Additional modes (e.g. `ship_with_bugs`, `stop_and_alert`) were considered during design session but are NOT in the Phase 2 locked spec. Don't add them in this slice; propose via a separate change-request if CEO wants them later.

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

1. **Authority interaction.** `auto_fix` should bypass authority checks for QA routing but still respect `force_manual` on the stage approval_mode per L5a's hard-lock rule. Recommend: read `stageSettings/approval.js` first; mirror its precedence in the qa_block_mode branch.
2. **NULL fallback.** `qa_block_mode=NULL` must preserve the current L5 behaviour exactly. Verify via existing `qa-block-flow.test.ts` suite — no test should need modification beyond new auto_fix cases.
3. **Smoke path.** Confirm the Smoke workflow preset sets `qa_block_mode='auto_fix'` at preset-apply time (via `workflowPresets.js`) — not just in the preset definition. Trace from `applyPreset` endpoint.
4. **Test-coverage additions.** Each path (NULL / auto_fix) × (authority granted / not granted) × (force_manual set / not set) needs coverage. Roughly 6-8 new cases.
5. **Banner removal.** `QaSection.tsx` line ~217 has a "Phase 3 pending" banner explaining that qa_block_mode isn't yet consumed. Strip it as part of this slice once the resolver is live.

End-to-end trace (must be in plan):
- Autonomous project · `qa_block_mode='auto_fix'` · QA recommends Fix Required → fix tasks materialise → run → re-test → project advances without CEO touch.
- Supervised project · `qa_block_mode='auto_fix'` · same recommendation → same behaviour (auto_fix is stronger than supervised default).
- Autonomous project · `qa_block_mode='auto_fix'` · stage `approval_mode='force_manual'` → pause anyway (force_manual wins per L5a hard lock).
- Any project · `qa_block_mode=NULL` · same recommendation → unchanged L5 behaviour (pause unless authority granted).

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

- `routeQaRecommendation` reads `projects.qa_block_mode` and branches on the 2 locked values.
- `auto_fix` path bypasses authority but respects `force_manual` per L5a hard-lock rule.
- `qa-block-flow` gains auto_fix-path test cases (6-8 new).
- Smoke run with `qa_block_mode='auto_fix'` completes without pause.
- No regression on default (NULL / `pause_until_authority`) behaviour.
- QaSection "Phase 3 pending" banner removed.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-23. Delete after #001b ships._
