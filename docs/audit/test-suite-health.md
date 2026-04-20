# Test-suite health

**Scope.** Failures in `npx vitest run tests/` that have **zero production impact**. Pure test drift — source-inspection greps that moved, hardcoded counts that grew, string literals that changed.

**Why this doc exists.** These entries used to live in [`open-issues.md`](./open-issues.md) as `#T01`. They were moved here on 2026-04-21 so open-issues stays focused on bugs that affect the running app. A file listed here is not a production bug — it's a test that drifted out of sync with real code.

**How this doc is different from open-issues.md.**

| open-issues.md | test-suite-health.md |
|---|---|
| Production bugs + architectural concerns | Test-only failures |
| Every entry has a "Blast radius" section covering what user-visible behaviour changes | Every entry: tests only; no runtime effect |
| Entries should be resolved fast | Entries can sit until a dedicated test-health slice |

**Rules for agents.**
- When the full vitest sweep fails: confirm the failure is **drift**, not a genuine regression. Run the specific suite against a known-good tip (e.g. prior commit). If numbers match, it's drift — log here. If a new test fails only against the current commit, it's a regression → open-issues.md instead.
- Do not delete tests as a shortcut. If an assertion is genuinely wrong, rewrite it behaviourally ("does calling fn(x) return y?") rather than greping source text.

## Status legend

- 🔵 **drift** — known test-only failure, no runtime impact.
- ✅ **resolved** — keep the entry for 30 days then delete.

---

### #T01 — Full test suite drift: 45 failures across 22 files (🔵)

**Status:** open — per-file categorisation complete; cleanup deferred to a dedicated test-health slice.
**Surfaced by:** Serial test run 2026-04-21 post-slice L2 (`vitest run tests/ --no-file-parallelism`). Superset of the 2026-04-20 pre-L1 baseline (19 files / 33 tests).
**Date:** 2026-04-21 (initial 2026-04-20)

**Symptom.** `Test Files 22 failed | 124 passed (146). Tests 45 failed | 2961 passed (3006)`. Failure rate: 1.5%. **No real production regressions.** All failures are drift from refactoring + feature additions + migration growth. Confirmed slice L2 did not introduce any new failures — `os-importer` checked against the L1 tip (`d674e86`) with L2 stashed shows the same 2 failures. None of the 45 touch `heartbeat`, `standup`, `scheduler`, or any file slices M1/M2/L1/L2 changed.

**Per-file breakdown — 2026-04-21.**

| File | Fails | Category | Why (one line) | Recommended fix (one line) |
|---|---|---|---|---|
| `tests/project-chat.test.ts` | 2 | SOURCE_INSPECTION | greps for `addMessage`/`getProjectChatData` signatures that moved during Phase C refactor | re-point grep to the new module or rewrite as behavioural (call fn + assert result) |
| `tests/cli-engine.test.ts` | 2 | SOURCE_INSPECTION | greps for `spawnCliChatStream` defaults + SSE inline-prompt pattern no longer in main file | update grep targets to match current cli-engine module layout |
| `tests/default-model-persistence.test.ts` | 3 | SOURCE_INSPECTION | expects StageSettingsDialog Claude-only dropdown + ProjectChat inline model selector + structured-response default — UI component shape changed | update expectations to current `StageSettingsDialog.tsx` / `ProjectChat.tsx` surface |
| `tests/engine-abstraction.test.ts` | 2 | SOURCE_INSPECTION + COUNT | engine file list missing `codexEngine.js`; delegation pattern no longer in cliEngineService | add codexEngine to expected list; re-grep the current cliEngineService entry point |
| `tests/github-lifecycle.test.ts` | 2 | COUNT + SOURCE_INSPECTION | hardcodes 27 migrations (repo has 92); greps for `engine_override` reset pattern that moved post-M2 | replace `toHaveLength(27)` with `toBeGreaterThan(27)`; re-point the sendBack grep to `orchestrator/deliverableReview.js` |
| `tests/os-importer.test.ts` | 2 | COUNT | seeds `governance` definitions: expects 5, got 6; expects 18 prompts, got 20+ (AI/verify/CLI review prompts grew) | update both constants to match seeded reality; prefer `toBeGreaterThan` where exact count isn't semantically meaningful |
| `tests/os-inventory-api.test.ts` | 3 | COUNT | same governance-count (5→6) + total-count (18→22) drift as os-importer, via the inventory query API | update all three `toBe` assertions to current seeded counts |
| `tests/os-repos.test.ts` | 1 | SCHEMA_DRIFT | `migration 038 — creates os_* foundation tables` test expects a specific set of tables; evidence tables added since | add the new evidence table names to the expected set (or switch to "contains these tables" vs "exactly this set") |
| `tests/os-workflow-api.test.ts` | 2 | COUNT + SOURCE_INSPECTION | migration-count hardcode + greps `orchestratorService` for `resolveStageModel` which now lives in `orchestrator/prompt.js` after M2 | update migration count; re-point the grep to the M2 barrel target file |
| `tests/phase1-sqlite.test.ts` | 3 | COUNT | migration-file count hardcoded at 18 (repo 92); task-type CLI-prompt assertion expects all departments in a single file post-M1 | replace with non-exact checks; update task-type grep to scan the taskRunner/ folder |
| `tests/phase2-datetime.test.ts` | 1 | COUNT | expects `ENGINE_MODELS.openclaw` empty; post-seeding it's non-empty | delete assertion (openclaw engine now has model definitions) or invert to assert non-empty |
| `tests/phase2-shared-components.test.ts` | 2 | SOURCE_INSPECTION | greps orchestratorService for `randomUUID()` + session-key format; both moved into `orchestrator/prompt.js` post-M2 | re-point the greps or test behaviourally (call the builder + inspect the key shape) |
| `tests/phase2-sse-utility.test.ts` | 1 | SOURCE_INSPECTION | expects `taskRunnerService` to import from sse utility; post-M1 barrel has the imports in `taskRunner/sseProgress.js` | re-point the grep into `server/services/taskRunner/` |
| `tests/phase5-orchestrator.test.ts` | 1 | SOURCE_INSPECTION | greps orchestratorService for CLI-prompt builders; post-M2 they live in `prompts/taskPromptBuilder.js` (re-exported) | re-point the grep to `server/prompts/taskPromptBuilder.js` |
| `tests/phase6-build-system.test.ts` | 1 | COUNT | playbook token budget check fails — `engineering/feature/static` assembles to more than 1200 tokens today | raise budget to 1500 OR trim the playbook; pick whichever matches product intent |
| `tests/pipeline-settings-integration.test.ts` | 1 | COUNT | hardcoded migration count drift (same pattern as phase1-sqlite + settings-analytics) | switch to `toBeGreaterThan(N)` with a comment explaining the floor |
| `tests/repos.test.ts` | 1 | SCHEMA_DRIFT | `migration 038` evidence-table expectation same root cause as os-repos.test.ts | same fix as os-repos; share a helper once cleanup lands |
| `tests/service-config.test.ts` | 1 | TEXT_DRIFT | expects `Modal uses overflow-auto for large sizes`; UI token swap removed the literal class | update to assert the current token-based rule or test behaviour |
| `tests/settings-analytics.test.ts` | 1 | COUNT | `files.length === 41` (repo has 92 migrations) — canonical count-drift case | replace with `toBeGreaterThan(41)` OR delete the check |
| `tests/task-cleanup-reset.test.ts` | 1 | SOURCE_INSPECTION | expects `Activity.tsx uses ErrorCard and ListSkeleton`; post-R15 refactor changed the imports | re-point grep to `src/features/activity/*` or assert a rendered element instead |
| `tests/task-description-quality.test.ts` | 1 | TEXT_DRIFT | expects `'Acceptance criteria check'` in validator detail; implementation now returns `'Some AC keywords not detected — manual review recommended...'` | update assertion OR rewrite behaviourally (was the check triggered?) |
| `tests/task-reset.test.ts` | 3 | SOURCE_INSPECTION | post-M2 greps expect patterns in orchestratorService.js that now live in `orchestrator/deliverables.js` + `orchestrator/deliverableReview.js` | re-point all three greps into the orchestrator/ sub-folder |

**Category totals.**

| Category | Files | Tests | % of failures |
|---|---|---|---|
| SOURCE_INSPECTION (grep of service source text) | 12 | ~22 | ~50% |
| COUNT (hardcoded counts that grew — migrations, prompts, governance defs) | 10 | ~18 | ~40% |
| TEXT_DRIFT (error/label string literals changed) | 2 | 2 | ~5% |
| SCHEMA_DRIFT (migration 038 evidence tables expanded) | 2 | 2 | ~5% |
| REAL_BUG | **0** | **0** | **0%** |

**Recommended fix — dedicated test-health slice.**

1. **Source-inspection tests are the root cause of brittleness** — every M1/M2/L1/L2 refactor broke more of them. Rewrite as **behavioural** where possible ("call fn(x) → assert y returned"). When that's genuinely hard (coverage for "does this file import X"), move the grep target to a stable barrel entry point and add a short `// If you move this, update tests/<file>.test.ts:<line>` comment.
2. **Count-drift tests**: swap exact `toHaveLength(N)` / `toBe(N)` for `toBeGreaterThanOrEqual(N)` with a comment explaining the floor. A count of 5→6 isn't a test failure — it's feature growth.
3. **Migration count**: stop hardcoding. Either read the floor from `migrations/` at test time and assert it's ≥ a baseline, or drop the check — it adds no signal.
4. **Text-drift**: update the two asserted strings to current reality, OR rewrite the underlying tests to assert behaviour rather than error-message wording.
5. **Schema-drift**: update the expected-table sets in `os-repos.test.ts` + `phase2-sse-utility.test.ts` (the two M038 tests share the same wrong expectation).

**Why this fix.** Brittle tests train agents to ignore failures. Today 45 failures are all drift; a genuine regression would blend in as the 46th — and a future slice might ship it unnoticed. A one-pass cleanup trades two hours of grunt work for a test suite we can trust. **Not a bundled drive-by** — touches too many files; deserves its own focused slice.

**Blast radius.** Tests only. No production behaviour change. Source-inspection pattern updates need a careful re-grep against the current code to avoid re-introducing false positives.

**Prerequisite for other slices.** None — slices can proceed against the currently-noisy suite because no failure is L1/L2-caused. But a future CI gate that fails the build on regressions becomes viable only after this cleanup.

**Resolution slice.** Dedicated `refactor(slice-tN):` test-health slice. Medium effort. Ship in one or two commits (by category). Can run in parallel with other backend slices.

---

_Last updated: 2026-04-21._
