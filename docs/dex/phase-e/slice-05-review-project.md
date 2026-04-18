# Slice 05 — `review_project` composite tool (§10 §5.1)

**Status:** pending
**Depends on:** nothing strictly required; proposals table + specialist dispatch already exist. **Blocks** slice 6 (completion hook) and slice 8 (autonomous cadence).
**Estimated size:** large (1.5+ days) — this is a multi-agent composite with filtering + task/proposal emission.

## 1. MUST READ FIRST

- `docs/dex/phase-e/10-dex-proposals.md` — full spec; slice scope = §5.1 "Review project X". Also read §1–§4 for the proposal shape + source enums.
- `docs/dex/phase-e/01-authority-model.md` §1 — specialist roster (Stitch/Rift/Nova/Echo) because this tool fans out to them.
- `docs/dex/phase-e/04-completion-workflow.md` §3 — DraftPlan of kind `review` is what this tool emits before execution.
- `docs/dex/08d-sub-agent-invocation.md` — sub-agent invocation contract.
- `docs/agent-references/coding-standards.md`.
- `docs/agent-references/ps-operations.md`.

## 2. Opening prompt

> Slice 5 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-05-review-project.md` in full, then
> `docs/dex/phase-e/10-dex-proposals.md` §1–§5.1.
> Research first: (a) how sub-agent invocation currently works
> (`grep -rn "subAgentInvocation\|invokeSubAgent" server/services/dex/`);
> (b) the proposals table current shape
> (`sqlite3 <db> "PRAGMA table_info(proposals)"`);
> (c) whether `DraftPlan.kind='review'` already has a path in
> `draftPlanBuilder.selectTasksForKind` (it does — returns `[]` today per §10
> §5.1 note). Confirm before extending.

## 3. Mistakes we made last time — don't repeat

N/A — first slice of this area.

Caution: specialists fan out in parallel (spec says "one batch, not serialised"). Preserving that parallelism is a correctness requirement, not an optimisation. Don't serialise.

## 4. What's shipped (context)

- `proposals` table extended via migration 078 with sources including `dex_project_review` and type `project_enhancement`.
- `proposalService` exposes `createProposal`, `mergeProposalsMany`, `splitProposal`, `attachEvidence`, `validate_proposal` etc. (verify current exports).
- `DraftPlan.kind='review'` exists as a valid kind in `draftPlanBuilder` but `selectTasksForKind` returns `[]` for it — "coming soon" note.
- Sub-agent invocation path: **research first** at `server/services/dex/subAgentInvocation.js` (if present).

## 5. What this slice ships — acceptance criteria

- [ ] New Dex tool `review_project` registered in the toolbelt. `capability_group='project_review'`, `danger_zone=false`, `requires_approval_in=[]`. Input: `{project_id}`. Validates project exists + is past spec stage.
- [ ] Intent parser recognises "review project X" → `intent='review_project'`, params `{project_name|project_id}` (spec §04 §2 intent list; the intent already exists — verify and extend rule matcher if needed).
- [ ] `review_project` posts a DraftPlan of kind=`review` to chat showing what specialists will run + approximate cost. CEO approves via standard `decide_plan` flow.
- [ ] On `approve_execute`: fans out to Stitch/Rift/Nova/Echo in parallel. Each gets a role-specific prompt (see §8 research items) + the project's artefacts (code dir, task list, deliverables, QA reports). Returns an array of findings `{severity, title, evidence, recommendation}`.
- [ ] Dex filters findings: `severity='obvious_fix'` → `create_task({project_id, stage='build', title, description=recommendation})`; everything else → `create_proposal({source:'dex_project_review', type:'project_enhancement', target_project_id, title, summary, evidence_json, recommendation, signal_strength})`.
- [ ] Summary posted to chat via `post_message`: "Reviewed project X. Filed N proposals, created M tasks, skipped K as low-signal. See Proposals tab."
- [ ] Monitor cleanup: tool cancels any open `project_completion` monitor it spawned if review was triggered from the completion hook (slice 6 integration point — leave a code comment for slice 6 to wire).
- [ ] Tests added.
- [ ] Typecheck clean; service boots clean; manual review against a real finished project on Paul's box (Gloworm 2.1 works as a target).
- [ ] CEO confirms: types "review project Gloworm 2.1" in Dex HQ; gets a review plan for approval; approval fires specialists; summary returns with proposal/task counts.

## 6. Files you'll touch

### Backend
- `server/services/dex/toolRegistry/review.js` (new) or extend `server/services/dex/toolRegistry/proposal.js` — new `review_project` tool.
- `server/services/dex/reviewProjectService.js` (new) — the composite orchestration: fan-out, collect, filter, emit.
- `server/services/dex/draftPlanBuilder.js` — extend `selectTasksForKind('review', ...)` to synthesise review tasks (one per specialist in the roster). Today returns `[]`.
- `server/services/dex/intentParser.js` — confirm / extend the `review_project` rule matcher. **Research first**: `grep -n "review_project" server/services/dex/intentParser.js`.

### Specialist prompts
- `server/prompts/review-stitch.md`, `review-rift.md`, `review-nova.md`, `review-echo.md` (new) — role-specific review prompts. Contract: each must return JSON `[{severity, title, evidence, recommendation}]`.
- **Research first:** existing prompt loader pattern in `server/services/dex/subAgentInvocation.js` — follow it.

### Tests
- `tests/review-project-service.test.ts` (new) — filter logic, task/proposal emission counts, monitor cleanup.
- `tests/review-project-tool.test.ts` (new) — tool registration, intent parse, DraftPlan kind=review non-empty.

## 7. Tests to add

Run individually.

- `tests/review-project-service.test.ts`
- `tests/review-project-tool.test.ts`
- Extend `tests/draft-plan-builder.test.ts` for the `kind='review'` path.

## 8. Known gotchas + research-first items

- **Research first:** the current shape of `proposalService.createProposal`. Confirm it accepts `evidence_json` + `signal_strength` (it should per migration 078). `grep -n "export function" server/services/proposalService.js`.
- **Research first:** sub-agent invocation path. Is there a single `invokeSubAgent(role, prompt, ctx)` helper, or does each call-site reinvent it? Lift a helper if needed.
- **Research first:** how specialists read a project's artefacts today. They likely receive a directory path; confirm in `server/services/dex/subAgentInvocation.js`.
- **Severity filtering.** Spec is loose here. Recommendation: treat the specialist's own `severity` field as authoritative; don't re-judge in Dex. `obvious_fix` → task; `improvement` | `suggestion` → proposal; `noise` / `info` → log but skip.
- **Cost envelope.** The DraftPlan shown to CEO must honestly estimate cost (four specialist calls, ~2-3k tokens each). Don't underreport — CEO approves based on the estimate.
- **Idempotency.** Reviewing the same project twice within a day should not create duplicate proposals. Use `proposalSimilarityService.detectAndCache` output (shipped in §10 §4) to dedupe — if the new proposal is ≥0.8 similar to an existing open proposal for the same project, attach_evidence to the existing one instead of creating a new one.
- **`create_task` destination stage.** Obvious-fix tasks land in `stage='build'` unless the fix is design-specific (specialist says so). Default `build` is the safe fallback.
- **Quality floor respect.** Specialists run their own review at THEIR role default tier. Don't override. Don't pin via `ctx.pinnedOverride`.
- **Don't block completion hook (slice 6) on this slice landing 100%.** Ship the minimum viable `review_project` first. Slice 6 invokes the tool and handles "no tool yet" gracefully.
- **Read §10 §5.3 (research) and §5.4 (validate_proposal) too** — nearby composite tools with similar shapes. You may naturally reuse helpers across them; plan the abstraction.
