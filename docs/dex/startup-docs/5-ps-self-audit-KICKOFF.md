# Step 5 · PS self-audit tool — let Dex audit Project Studio itself

**Internal tag.** Phase E Slice 7 · tool name `audit_ps`.

**What this file is.** Copy-paste session starter for **step 5 of 6** before the UI rebuild. Paste the block below into a new Claude Code session.

**Where this sits in the plan.** Meta capability. Builds a Dex tool that audits PS itself (its own audit_log, validation reports, playbook health, retry patterns, cost drift). Produces improvement proposals into the "Project Studio" meta-project's reactive lane. Makes future backlog audits a tool call instead of a 2-hour manual session like the one we just ran.

**Ceremony.** TWO-step — scoping investigation first, then plan mode. You flagged 2026-04-23 that we should investigate what else might belong beyond the 3 signals in the existing slice doc before committing to a plan.

**Why.** PS is dogfooding itself. The first time you run `audit ps` after this ships, Dex will file proposals like "these 4 error types happened 50 times in the last 7 days" or "Opus is being used for stage X but sonnet matches quality and costs less." You'll approve the ones that matter. Over time PS improves itself.

**Branch.** `system-audit` (local only).

---

## The prompt — copy-paste below this line

```
Starting Slice 7 `audit_ps` — TWO-step ceremony. Scoping investigation first, then plan-mode.

We're continuing `system-audit` branch work on Project Studio.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself.

THE SLICE TO PICK UP:

**Phase E Slice 7 — `audit_ps` composite tool.** Existing design at `docs/dex/phase-e/slice-07-audit-ps.md` proposes 3 signals (audit_log error patterns / validation_reports pass-rate / playbook-mismatch). CEO asked me to investigate what else belongs in scope before plan-mode.

STEP 0 — scoping investigation. Do NOT plan-mode yet. Research + propose a final signal list.

Do not write any code. The scoping output is a written recommendation with evidence.

---

## STEP 0.A — READ THE EXISTING SPEC + CONTEXT

1. `docs/dex/phase-e/slice-07-audit-ps.md` — existing design, full.
2. `docs/dex/phase-e/10-dex-proposals.md` §5.2 — parent spec (`audit_ps` source + proposal routing).
3. `docs/dex/phase-e/01-authority-model.md` §2 — confirm `ps_improvement` proposal type allowed by `proposals` CHECK constraint post-migration 078.
4. `docs/audit/outstanding-work.md` — item 7 context + the 6 additional signals I sketched in the session handoff.
5. `docs/dex/phase-e/slice-05-review-project.md` — sibling pattern if slice 5 helpers are reusable for specialist fan-out.

## STEP 0.B — INVESTIGATE AVAILABLE SIGNALS

From the 2026-04-23 design handoff, 10 candidate signals were surfaced. Your job is to verify which are practical today given the repo's telemetry.

For each candidate, check: does the data exist? is it queryable? would a proposal be actionable?

1. **Error patterns** — `SELECT event_type, COUNT(*) FROM audit_log WHERE created_at > date('now','-7 days') GROUP BY event_type ORDER BY 2 DESC LIMIT 20;` → clear signal; already in slice doc.
2. **Validation pass-rate** — `validation_reports` table schema + aggregate. Already in slice doc.
3. **Playbook drift** — playbook text vs task completion history. Already in slice doc.
4. **Retry patterns** — `SELECT task_id, COUNT(*) FROM task_run_attempts GROUP BY task_id HAVING COUNT(*) >= 2` over last N days. Recommend INCLUDE.
5. **Cost drift** — tasks exceeding `token_estimate` (if populated) by 10x. Check if `token_estimate` is reliably populated; check `task_run_attempts.cost_usd` aggregation. Recommend INCLUDE if signal reliable.
6. **Orphan task detector** — tasks with no work_queue row. Recommend INCLUDE as a CANARY for L10 (after L10 ships this should be near-zero; if it's not, audit_ps flags L10 has a gap).
7. **Silent failure detector** — `work_queue.status='failed'` rows without corresponding `PLAN_CHAIN_PAUSED` audit. Recommend INCLUDE as canary for Phase 3b.
8. **Authority rule drift** — unused grants, persistently-escalating rules. Requires 30-day history; check `audit_log` for `AUTHORITY_*` events. May or may not have enough signal. Recommend DEFER to v2 unless data is rich.
9. **Notification noise** — harder to detect programmatically (requires CEO feedback signal). Recommend DEFER.
10. **Specialist prompt quality** — specialists whose deliverables QA-fail repeatedly. Cross-join task + QA recommendation. Recommend INCLUDE if cross-join tractable.
11. **Stale tool usage** — toolbelt tools with zero usage in N days. Requires tool-usage telemetry; check if ledger records tool invocations. Recommend INCLUDE if ledger provides the data.
12. **Reactive queue depth** — only meaningful POST Phase 3 UI. Recommend DEFER.
13. **Engine allocation anomalies** — tier-3 used for tier-1-appropriate tasks. Requires "appropriate tier" definition. Recommend DEFER until we have that heuristic.

For each INCLUDE candidate, specify:
- The SQL / data source
- Threshold that triggers a proposal
- What the resulting proposal should say (one-line template)
- Dedupe strategy (prevents re-filing same proposal daily)

## STEP 0.C — PRODUCE SCOPING RECOMMENDATION

Write to `/home/paul/.claude/plans/slice-7-audit-ps-scoping.md`. Sections:
- Final signal list (recommended INCLUDE set)
- Per-signal spec (source, threshold, proposal template, dedupe)
- Deferred signals (with "why defer" one-liner)
- Dependencies (e.g., retry patterns + silent-failure depend on L10 shipping first? check)
- Test strategy (per-signal fixture-based tests)
- Rough effort estimate

Call `ExitPlanMode` to present scoping. CEO approves the signal list. Ultraplan refinement likely.

---

## STEP 1 — AFTER SCOPING APPROVED, FULL PLAN MODE

Once CEO approves the signal list, enter `EnterPlanMode` again and write the actual implementation plan to `/home/paul/.claude/plans/slice-7-audit-ps-impl.md` covering:
- New `server/services/dex/auditPsService.js` — core audit logic per signal
- New `server/services/dex/toolRegistry/audit.js` — `audit_ps` tool registration (tool does NOT exist today; confirmed via grep)
- **intentParser rule already exists** at `server/services/dex/intentParser.js:115` matching `audit (ps|project studio)` → `intent='audit_ps'`. No new rule needed; just ensure the tool hooks into the existing intent.
- Mission-control project_id resolution — **verified: `project-mission-control` exists in DB with slug `mission-control`**. Use this literal as `target_project_id` for all ps_improvement proposals.
- `proposals` table accepts `type='ps_improvement'` — migration 078 shipped this kind (verified).
- Tests: `tests/audit-ps-service.test.ts` (per-signal) + `tests/dex-audit-ps-tool.test.ts` (integration)
- UI: post-summary message to Dex HQ global session via `post_message` — "Audited PS. Filed N proposals, skipped M duplicates. See Proposals tab."

Call `ExitPlanMode` for plan approval. Then execute.

---

## STEP 2 — EXECUTE

Commit prefix `feat(slice-07):`.

Critical suites:
- NEW `audit-ps-service`
- NEW `dex-audit-ps-tool`
- `dex-plan-tools` (for intentParser rule)
- `notification-phase-e` (if any new notifications fire)

Manual run: type "audit PS" in Dex HQ global scope. Confirm proposals appear in Inbox under Project Studio meta-project.

---

## Acceptance criteria

- `audit_ps` tool callable via toolbelt + via Dex HQ natural-language.
- Produces at least 1 coherent proposal on first real run.
- Proposals target `project-mission-control` (meta) — appear in its Proposals tab.
- Similarity dedupe prevents duplicate proposals across runs.
- Summary message posts to global Dex HQ session.
- Approved signal set implemented; deferred signals explicitly not shipped.

---

## Non-negotiable rules

Same as other slices. Full workflow in `docs/audit/handoff-2026-04-21.md`.
```

---

_Kickoff created 2026-04-23. Delete after Slice 7 ships._
