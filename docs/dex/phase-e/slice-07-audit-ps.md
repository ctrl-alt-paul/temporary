# Slice 07 — `audit_ps` composite tool (§10 §5.2)

**Status:** pending
**Depends on:** nothing strictly required. **Blocks** slice 8 (autonomous cadence uses this tool).
**Estimated size:** medium (1 day)

## 1. MUST READ FIRST

- `docs/dex/phase-e/10-dex-proposals.md` §5.2 — the audit_ps behaviour + expected data sources.
- `docs/dex/phase-e/01-authority-model.md` §2 — this tool creates proposals with type=`ps_improvement`; confirm proposal types allowed by the `proposals` CHECK constraint after migration 078.
- `docs/dex/phase-e/slice-05-review-project.md` — shares structural patterns (specialist fan-out + proposal emit). If slice 5 shipped first, reuse its helpers.
- `docs/agent-references/coding-standards.md`.

## 2. Opening prompt

> Slice 7 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-07-audit-ps.md` in full, then
> `docs/dex/phase-e/10-dex-proposals.md` §5.2.
> Research first: (a) mission-control project id is `project-mission-control` with name `Project Studio` (verified 2026-04-18 via `SELECT id, name FROM projects WHERE id='project-mission-control'`). Use that id as `target_project_id` for PS proposals;
> (b) inspect `validation_reports` table shape (`PRAGMA table_info(validation_reports)`);
> (c) review last-7-day audit_log patterns the tool should flag
> (`SELECT event_type, COUNT(*) FROM audit_log WHERE created_at > date('now','-7 days') GROUP BY event_type ORDER BY COUNT(*) DESC LIMIT 20`).

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

General discipline: don't over-flag. This tool files PROPOSALS that require CEO review. A single noisy audit event repeated 500 times is ONE proposal, not 500.

## 4. What's shipped (context)

- Migration 078 extended the `proposals` table CHECK constraints to include `ps_improvement` type + `dex_ps_audit` source.
- `proposalService.createProposal` + similarity caching (§10 §4) are in place.

## 5. What this slice ships — acceptance criteria

- [ ] New Dex tool `audit_ps` in the toolbelt. Input: `{window_days?=7}`. No project_id required — the tool always targets the mission-control project id (resolved at runtime).
- [ ] Audit analyses three signals:
  1. **audit_log error patterns**: group last-N-day errors by `event_type`; events with ≥5 occurrences become one proposal each.
  2. **validation_reports**: pass-rate < 70% over last-N-days → proposal.
  3. **playbook ↔ stage-history mismatch**: if a stage's playbook references tools/steps that don't appear in the task completion histories for that stage, flag as "playbook drift".
- [ ] Each finding calls `create_proposal({source:'dex_ps_audit', type:'ps_improvement', target_project_id=<mission-control-id>, ...})`.
- [ ] Similarity dedupe: if an open proposal with ≥0.8 similarity already exists (via `proposalSimilarityService`), `attach_evidence` to it instead of creating a duplicate.
- [ ] Summary posted via `post_message` to the Dex HQ global session: "Audited PS. Filed N proposals, skipped M duplicates. See Proposals tab."
- [ ] Intent parser rule: `audit ps` / `audit project studio` / `audit dex` → `intent='audit_ps'`.
- [ ] Tests added.
- [ ] Typecheck clean; service boots; manual run against the live DB produces at least one coherent proposal.
- [ ] CEO confirms: types "audit PS" in Dex HQ; gets a summary; sees the proposals with `source=dex_ps_audit` in Proposals tab.

## 6. Files you'll touch

### Backend
- `server/services/dex/auditPsService.js` (new) — reads the three signals, emits proposals.
- `server/services/dex/toolRegistry/audit.js` (new or extend existing) — register the `audit_ps` tool.
- `server/services/dex/intentParser.js` — add "audit ps" rule matcher.
- If slice 5 shipped: share any finding→proposal emission helpers you built there.

### Tests
- `tests/audit-ps-service.test.ts` (new) — error-pattern grouping, validation-pass-rate threshold, playbook-mismatch detection, similarity dedupe.

## 7. Tests to add

Run individually.

- `tests/audit-ps-service.test.ts`

Manual check: run the tool against the live DB and inspect the output proposals — are they actionable or noise? If noise, tighten thresholds.

## 8. Known gotchas + research-first items

- **Mission-control project id is the literal string `project-mission-control`** (name: `Project Studio`). Verified 2026-04-18. Hardcode with a commented constant; cache in a dex_setting (`mission_control_project_id`) only if the id ever becomes configurable.
- **`validation_reports` table exists** (verified 2026-04-18 via `sqlite3 <db> ".tables"`). Inspect columns before writing the query.
- **Research first:** how playbooks are addressed. Files at `docs/project-studio/playbooks/{department}/{type}.md`. Compare expected tool names (parse markdown) against observed tool_name values in audit_log for completed stages.
- **Noise threshold is a judgement call.** Start conservative (≥5 occurrences for audit-log grouping, <70% for validation). CEO can tune via `dex_settings.audit_ps_error_threshold` / `audit_ps_validation_threshold` if needed — leave hooks but don't build the settings UI in this slice.
- **Proposals signal_strength.** Use `moderate` by default; `high` when data is strong (e.g., 100% of last-week runs failed validation on a specific task type).
- **Don't auto-approve PS proposals.** `dex_ps_audit` proposals must land in Proposals tab with status=`pending_review` for CEO. No auto-validation.
- **Write a summary chat message even when zero findings** — "Audited PS. Everything's clean." tells the CEO the tool ran.
