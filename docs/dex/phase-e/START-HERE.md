# START HERE — Phase E Implementation

**For:** The agent starting a fresh session to implement Phase E.
**Working directory:** `/home/paul/.openclaw/workspace/projects/mission-control`
**Phase E branch (target):** `phase-e-dex-intelligence` (to be created from `main` when implementation starts)

---

## Opening prompt (copy/paste into the fresh session)

> We're implementing Phase E (Dex HQ Intelligence) in the Mission Control / PS codebase.
> Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`
>
> Before writing any code, read these in order:
>
> 1. `docs/dex/phase-e/00-index.md` — phase contract + 32 acceptance prompts
> 2. `docs/dex/phase-e/12-migration-rollout.md` — migrations 073–077 + feature flags + 15 smoke tests
> 3. `docs/dex/phase-e/01-authority-model.md` — spine
> 4. `docs/dex/phase-e/02-manual-vs-orchestrated.md`
> 5. `docs/dex/phase-e/03-tier-resolution.md`
>
> Also read the coding standards before touching any code:
> - `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md`
> - `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md`
>
> Global rules in `~/.claude/CLAUDE.md` already apply — follow them strictly
> (700-line cap, no `any`, design tokens, path aliases, no silent errors).
>
> Start **Group 1** implementation only (governance spine):
> - Migration 073 (authority_rules table, decision_json + engine_used on task_run_attempts, min_tier_override columns)
> - `authority_rules` service + seed data
> - Decision-record writer (§01 §4 schema) wired into `runTask`
> - Quality-floor veto (§01 §3) — specialist check + `paused_quality_floor` status + notification
>
> Everything behind feature flags per §12. Do NOT touch Group 2+ work yet.
>
> Work incrementally:
> 1. Write migration 073 SQL first, apply it, verify schema.
> 2. Report back. Then proceed to authority_rules service.
> 3. Report back again. Then decision-record writer + resolver refactor.
> 4. Report back. Then quality-floor veto.
>
> Ask before making structural choices not pinned in the specs.

---

## Why these docs, in this order

- **00-index** — sets context: what Phase E is, the 32 acceptance prompts that define "done", and the dependency graph so you know what ships when.
- **12-migration-rollout** — gives the migration numbers, the feature-flag inventory, and the 15 smoke tests. Reading this second stops you from accidentally picking numbers or patterns that clash with the plan.
- **01, 02, 03** — Group 1 itself. Read in order because 02 references concepts from 01, and 03 references concepts from both.

You don't need to read Groups 2–4 to start Group 1. When Group 1 is merged, the opening prompt for Group 2 will say "read 04, 05, 08" and so on.

---

## Key invariants you must preserve

These come up repeatedly; glance at them before coding each subtask:

- **Authority is data**, not code. Every gate/escalation decision queries `authority_rules`. No hardcoded `if (action === 'approve_gate') ...` branches outside the authority service.
- **Decision record on every run**, whether manual or orchestrated, specialist-led or CEO-manual. `task_run_attempts.decision_json` is never null for a started attempt.
- **Manual vs orchestrated never silently crosses**. `mode='manual'` runs SKIP specialist judgment; `mode='orchestrated'` runs always apply it. See §02 §4.
- **Quality-floor veto has three resolution options** only: approve higher tier / wait for credits / force-run (with ≥10 char rationale). Don't add a fourth without updating §01.
- **Tier structure is primary + optional fallback** per tier, never more. See §03 §9.
- **CEO authority is unrestricted** but explicit and logged. Every CEO override writes `override.type` + rationale into the decision record.
- **Coding standards apply to this Phase E code itself**. 700-line cap, no `any`, design tokens, services layer, path aliases, no silent catches.

---

## What's out of scope for Group 1

These are specced but land in later groups — don't build them yet:

- Dry-run brief / DraftPlan rendering (Group 2, §04)
- Notification event-type remap (Group 2, §05)
- Monitor hygiene fixes — scaffold loop, README rule, per-role autonomy (Group 2, §08)
- Calendar planning tools (Group 3, §09)
- Dex-driven proposals + validation-from-chat (Group 3, §10)
- Credits attribution + forecast-aware scheduling (Group 3, §11)
- Coding-standards OS definition + post-run validators (Group 4, §06)
- UI parity (Group 4, §07)
- Dex Guide maintenance (Group 4, §13)

If the specs seem to require one of these for a Group 1 piece to work, pause and ask — there's probably a stub or feature flag already planned.

---

## When Group 1 is done

Run the Group 1 smoke tests from §12 §5 (items relevant to governance spine: #1 manual run, #5 quality-floor veto, #13 autonomy + approval interaction). Report results. Then we decide whether to merge Group 1 on its own or bundle with Group 2.

---

## Contact points in the specs

| Question | Doc | Section |
|---|---|---|
| What decision should Dex make alone? | 01-authority-model | §2 seed rules table |
| What does the decision record look like? | 01-authority-model | §4.2 schema |
| How does veto fire and get resolved? | 01-authority-model | §3 |
| Manual vs orchestrated — which codepath? | 02-manual-vs-orchestrated | §4 |
| Tier resolution signal order | 03-tier-resolution | §5 |
| Primary/fallback tier shape | 03-tier-resolution | §9 |
| Migration SQL for 073 | 01 §7 + 12 §1 | authoritative |
| Feature flags available | 12-migration-rollout | §3 |
| Which smoke tests gate merge | 12-migration-rollout | §5 |

---

_This doc is a launcher. Phase E itself is specified in 00–13._
