# Slice 05 — Reviews + specialist personas + prompt editor + cadence UI

**Status:** pending
**Depends on:** nothing strictly required; proposals table + specialist dispatch already exist. **Blocks** slice 6 (completion hook) and slice 8 (autonomous cadence).
**Estimated size:** 2–3 days — combined from original slice 5 + the 5.5 prompt-editor work that CEO pulled in.

## 0. CEO-driven scope change (2026-04-19)

The original slice 5 was just `review_project` — a multi-agent composite with
filtering + task/proposal emission. CEO expanded it to include what would have
been slice 5.5 (specialist persona + prompt editor) and a settings-UI surface
for the autonomous review/audit cadences (which was otherwise drifting toward
"probably slice 9" without being in slice 9's scope).

Bundled-in scope now covers:

- Specialist personas for all 6 specialists (Stitch/Rift/Nova/Stride/Knox/Echo)
  stored in `os_definitions` (the existing `dex_settings.persona_prompt` is
  Dex-only and stays where it is).
- Four review task-type prompts (one per specialist in the review roster).
- Prompt assembly contract: persona (role-wide) + task-type prompt (task-specific)
  compose at run time; task-type wins on disagreement. This answers and closes
  the "specialist prompt layering" entry in `open-questions.md`.
- Renamed "Persona Prompt" tab → "Personas & Prompts" with a 7-pill switcher
  (Dex + 6 specialists). Per agent: one persona editor + a collapsible list
  of task-type prompts. Version history on every prompt (free via
  `os_definitions` versioning).
- New "Autonomous reviews" section on the Heartbeat tab surfacing
  `auto_review_cadence_days` (already seeded at 0) and
  `auto_ps_audit_cadence_days` (already seeded at 7). Heartbeat tab is the
  established home for Dex-autonomous-behaviour settings.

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

### 5a. Backend — review orchestration

- [ ] New Dex tool `review_project` registered in the toolbelt. `capability_group='project_review'`, `danger_zone=false`, `requires_approval_in=[]`. Input: `{project_id}`. Validates project exists + is past spec stage.
- [ ] Intent parser recognises "review project X" → `intent='review_project'` (matcher already exists at `intentParser.js:110` — verified).
- [ ] `review_project` posts a DraftPlan of kind=`review` to chat showing what specialists will run + approximate cost. CEO approves via standard `decide_plan` flow.
- [ ] On `approve_execute`: fans out to Stitch/Rift/Nova/Echo in parallel. Each gets persona+task-type prompt + project artefact context. Returns array of findings `{severity, title, evidence, recommendation}`.
- [ ] Dex filters findings: `severity='obvious_fix'` → `create_task({project_id, stage='build', ...})`; `improvement`/`suggestion` → `create_proposal({source:'dex_project_review', type:'project_enhancement', ...})`; `noise`/`info` → log only.
- [ ] Summary posted to chat: "Reviewed project X. Filed N proposals, created M tasks, skipped K as low-signal."
- [ ] Dedupe: proposals ≥0.8 similar (Jaccard via `proposalSimilarityService`) to an existing open `dex_project_review` proposal for the same project → `attach_evidence` to the existing row instead of creating.
- [ ] Monitor cleanup: leave a TODO comment where the completion-hook will wire in slice 6.

### 5b. Backend — personas + prompt storage

- [ ] Migration seeds `persona/{stitch,rift,nova,stride,knox,echo}` into `os_definitions` (six specialist personas). Sensible defaults per role.
- [ ] Migration seeds `task-prompt/{stitch,rift,nova,echo}/review` into `os_definitions` (four review task-type prompts).
- [ ] Shared `loadPrompt(key, fallback)` util lifted from the four services that duplicate it today (`osVerificationService`, `osWorkflowChangeService`, `osCliReviewService`, `osAiReviewService`). Used by `reviewProjectService` and any future prompt-loading caller.
- [ ] Prompt assembly contract in `reviewProjectService`: final prompt = `persona/{agent}` + `task-prompt/{agent}/review` + per-task context (project path, recent tasks/deliverables summary). Task-type prompt wins on disagreement.

### 5c. Frontend — Personas & Prompts tab

- [ ] Rename "Persona Prompt" tab to "Personas & Prompts" in `DexSettingsPage`.
- [ ] 7-pill switcher across Dex + 6 specialists. Selecting a pill loads that agent's persona + task-type prompts.
- [ ] Per agent: persona editor (textarea + save + version history — same UX the current Dex persona editor uses) + collapsible list of task-type prompts (one card per prompt, expandable to edit, version history on each).
- [ ] Version history uses `os_definitions` versions directly — revert picks an older version as current.
- [ ] Dex's existing persona stays functional during the rename (same storage key, just surfaced inside the new tab).

### 5d. Frontend — Autonomous reviews section

- [ ] New section on the Heartbeat tab titled "Autonomous reviews" surfacing `auto_review_cadence_days` (0 = off) and `auto_ps_audit_cadence_days` (default 7). Uses the existing `SettingRow` + number-input pattern.
- [ ] Copy explains what 0 means (off) and what >0 means (every N days).

### 5e. Verification + sign-off

- [ ] Tests added (see §7).
- [ ] Typecheck clean; service boots clean.
- [ ] CEO confirms: types "review project Gloworm 2.1" in Dex HQ; gets a plan for approval; approval fires specialists; summary returns. Separately edits Stitch persona + Stitch's review prompt via the new tab and reruns — new text is in effect. Sets `auto_review_cadence_days` via Heartbeat tab and confirms write persists.

## 6. Files you'll touch

### Backend
- `server/db/migrations/0NN_specialist_personas_and_review_prompts.sql` (new) — seeds 6 personas + 4 review task-type prompts into `os_definitions` using the existing `upsertDefinition` pattern.
- `server/services/dex/toolRegistry/review.js` (new) — new `review_project` tool.
- `server/services/dex/reviewProjectService.js` (new) — composite orchestration: assemble prompt, fan out, filter, emit, dedupe.
- `server/services/dex/draftPlanBuilder.js` — extend `selectTasksForKind('review', ...)` to synthesise 4 virtual plan tasks (one per specialist). Today returns `[]`.
- `server/services/promptLoader.js` (new) — lifts the `loadPrompt(key, fallback)` helper currently duplicated across four services. Those four services migrate to import from here.
- `server/services/dex/intentParser.js` — matcher already exists at line 110-111, no change needed (flag verified in §8).

### Prompt storage (os_definitions rows, seeded by migration)
- `persona/{stitch,rift,nova,stride,knox,echo}` (6)
- `task-prompt/{stitch,rift,nova,echo}/review` (4)

No `.md` files on disk — per CLAUDE.md, all managed prompts live in `os_definitions`.

### Frontend
- `src/features/dex/settings/PersonaPromptTab.tsx` → rename file + component to `PersonasAndPromptsTab.tsx`. Add 7-pill switcher. Preserves Dex persona editor as one of the 7 slots.
- `src/features/dex/settings/TaskPromptEditor.tsx` (new) — collapsible card for editing one task-type prompt, with version history.
- `src/features/dex/DexSettingsPage.tsx` — tab label rename.
- `src/features/dex/settings/HeartbeatTab.tsx` — add "Autonomous reviews" section.
- Possibly `src/services/DexHqService.ts` — add typed helpers for `os_definitions` CRUD by key if not already present.

### Tests
- `tests/review-project-service.test.ts` (new) — filter logic, emission counts, dedupe behaviour. Mocks `invokeSubAgent`.
- `tests/review-project-tool.test.ts` (new) — tool registration + DraftPlan kind=review non-empty.
- Extended `tests/draft-plan-builder.test.ts` — `kind='review'` yields 4 synthesised tasks.
- `tests/prompt-loader.test.ts` (new) — shared util returns DB value or fallback.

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
