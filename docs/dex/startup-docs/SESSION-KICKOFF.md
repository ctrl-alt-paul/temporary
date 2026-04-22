

# SESSION-KICKOFF — Phase 2 implementation slices (P2a – P2e)

**What this file is.** A reusable session-start prompt for picking up any Phase 2 implementation slice (P2a panel shell, P2b presets, P2c gear icon, P2d soft-deprecation, P2e hard-removal). Paste the block below into a new Claude Code session — adjust the single slice-reference line if pointing at P2b/c/d/e instead of P2a.

**When to use.** At the start of a fresh session that will implement any Phase 2 sub-slice. The design docs in this folder are already locked — this prompt forces the research-first gate so the implementation agent verifies the design hasn't drifted against the repo before writing any code.

**Per-slice ceremony** (locked 2026-04-22):
- P2a = full plan-mode cycle
- P2b = short plan cycle
- P2c = skip plan, execute directly (30-line ChatPanel edit)
- P2d = short plan cycle
- P2e = skip plan, execute directly (deletion sweep)

For P2c and P2e, swap the STEP 6 reporting requirement for "report the drift check findings + propose the commit sequence; execute on approval." Everything else stays.

---

## The prompt — copy-paste below this line

```
Starting P2a — full plan-mode cycle per design ceremony

We're continuing Phase 2 ProjectSettingsPanel work on branch `system-audit`.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check. Reports in plain English, numbered questions, recommendations per question, concrete examples for abstract claims. Audit your own diff for hardcoded business values before every commit — if a threshold, cadence, retention window, or user-facing copy-number isn't in `dex_settings` with a UI surface, it's a defect.

THE SLICE TO PICK UP:

**P2a** — Panel shell + migration + wire all 7 pills on the project detail page. // Change this line if I tell you a different slice (P2b/P2c/P2d/P2e).

Per-slice ceremony (locked 2026-04-22):
- P2a = full plan-mode cycle
- P2b = plan cycle
- P2c = skip plan, execute directly
- P2d = plan cycle
- P2e = skip plan, execute directly

Do not write any code, run any test, or make any commit until you have completed every step below and reported back to me. Per-concern commits only. Never bundle multiple acceptance criteria into one commit.

---

## STEP 1 — READ THESE DOCS IN ORDER, IN FULL

Phase 2 design (build spec — CEO-approved, locked; source of truth for WHAT to build):
1. `docs/dex/phase-2-projects-settings/00-index.md` — overview + locked decisions + per-slice ceremony
2. `docs/dex/phase-2-projects-settings/01-context-and-goals.md` — why + success criteria + non-goals
3. `docs/dex/phase-2-projects-settings/02-panel-architecture.md` — shared component shape, two entry points, sub-component layout
4. `docs/dex/phase-2-projects-settings/03-pills.md` — all 7 pills with plain-English descriptions + field-to-table mappings
5. `docs/dex/phase-2-projects-settings/04-presets.md` — 4 bundles (locked values; Smoke = `autonomous` + 45m timeout)
6. `docs/dex/phase-2-projects-settings/05-migration.md` — retirement sequence + parity checklist
7. `docs/dex/phase-2-projects-settings/06-backend-contract.md` — migration shape, endpoints reused, ledger expectations
8. `docs/dex/phase-2-projects-settings/07-phase-boundaries.md` — Phase 2 storage vs Phase 3 resolver wiring
9. `docs/dex/phase-2-projects-settings/08-implementation-slices.md` — your slice's §P2x section
10. `docs/dex/phase-2-projects-settings/wireframes/index.html` — open once in a browser, anchor your UX mental model

Audit + branch state:
11. `docs/audit/handoff-2026-04-21.md` — session handoff; Phase 2 section has the locked next-up table
12. `docs/audit/open-issues.md` — active concerns (#003, #004 residual, #012, #001b residual all touch Phase 2 pills)
13. `docs/audit/system-concerns/modularity-map.md` — shipped slices + refactor queue

The design docs are CEO-approved and were file:line-backed on 2026-04-21. Code may have drifted since. Flag drift; don't silently adapt.

## STEP 2 — REFRESH ON STANDARDS + LOAD MEMORY

On VM (not in the PS folder):
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md` — mandatory before any code
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — verify against sqlite for this slice's columns
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md` — if you touch dex toolbelt paths
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-validation-reference.md` — if the slice touches validation rules

Memory (`~/.claude/projects/-home-paul/memory/`):
- `MEMORY.md` — index
- `project_system_audit_branch.md` — operational history of this branch
- `feedback_test_run_isolation.md` — **critical for tests**: stop PS first; run each suite one at a time; batching hangs the VM
- `feedback_audit_hardcoded_values.md` — business values must live in `dex_settings` with UI surface
- `feedback_fix_it_once.md` — full scope in one slice
- `feedback_investigate_dont_ask.md` — verify yourself, don't ask CEO
- `feedback_report_format.md` — plain English, numbered questions, recommendations, examples

## STEP 3 — READ THE EXISTING SURFACES THIS SLICE REPLACES / REUSES

You're replacing StageSettingsDialog (mount site #1) on the project detail page at P2a. Site #2 (inside Dex HQ ProjectsTab card) stays until P2d. Read these to anchor the migration:

Frontend:
- `src/features/project/StageSettingsDialog.tsx` — 858 lines, 5 tabs (Engine & Model / Approvals / Execution / GitHub & Docs / Dex). Every knob has a landing pill; if one ISN'T covered by the design, flag it.
- `src/features/project/ProjectDetailPage.tsx:568-570` — current mount site #1 (you replace this at P2a).
- `src/features/project/ProjectDetailPage.tsx:52` + `:384` — `showStageSettings` state and the Settings breadcrumb button (button stays; state renames to `showProjectSettings`).
- `src/features/dex/settings/ProjectsTab.tsx` + `ProjectCard.tsx` — per-project cards. Autonomy + scheduling + 6 authority overrides + tool allowlist live here; all lift into the panel. Mount site #2 at `ProjectCard.tsx:116-122` — do NOT touch in P2a.
- `src/features/dex/settings/authorityActions.ts:22-25,27-70` — the 6 CEO-governable Dex actions. Lines 22-25 explicitly exclude retry_*, tier_upgrade, switch_provider, pause_task, budget_*, file_proposal, veto_quality_floor as "operational, not governance". Panel UI must NOT surface those.
- `src/features/dex/settings/SettingRow.tsx` — canonical row layout (reuse).
- `src/features/dex/settings/AuthorityPill.tsx` — canonical three-state pill (auto/escalate/block) for authority toggles.
- `src/components/ui/Tabs.tsx` — canonical tab primitive (already used in DexSettingsPage).
- `src/components/ui/Modal.tsx` — canonical modal wrapper (caller wraps ProjectSettingsPanel in this).
- `src/features/project/settings/GitHubDocsTab.tsx` — content lifts into the Integrations pill.
- `src/features/project/GitHubSection.tsx` — referenced from IntegrationsSection; reuse, don't duplicate.
- `src/features/project/ProjectDexSettings` (component — used at `StageSettingsDialog.tsx:825`) — today's Dex tab; content lifts into the General pill.
- `src/features/dex/components/ChatPanel.tsx:177-202` — header row where P2c will add the gear icon (NOT P2a scope).

Backend:
- `server/services/stageSettings/executionContext.js:42-61` — the L5a unified resolver. **Sacred — do NOT touch its signature.** Every execution path reads through it. New columns (`reports_mode`, `qa_block_mode`) are NOT consumed here in Phase 2.
- `server/services/stageSettings/constants.js:26-30` — backend `AUTHORITY_ACTIONS`. `AUTO_RUN_QA_FIXES` is here but NOT in the frontend `authorityActions.ts`. P2a's QA pill promotes it to a CEO toggle (new UI surface, existing backend).
- `server/services/notificationDispatcher.js:299-334` — `resolvePreference` cascade. Under locked decision A2, P2a's Notifications pill writes `notification_preferences` rows with `scope='project'`; dispatcher already consults them.
- `server/routes/pipeline.js` — `/stage-settings`, `/build-engine`, `/execution-settings`, `/file-content`, plus the L7 `/docs/list`. P2a extends the `PATCH /api/pipeline/projects/:id` handler's allowlist to accept `reports_mode` + `qa_block_mode`.
- `server/services/projectService.js` — `updateProject()` allowlist. Check current shape before extending.
- `server/routes/dexAuthority.js` — already-ledgered authority upserts (`AUTHORITY_RULE_UPSERTED` / `_DELETED`).
- `server/services/qaBugRoutingService.js` — reads `auto_run_qa_fixes` authority grant; stays unchanged in P2a (P2a promotes UI surface only).

## STEP 4 — VERIFY ENVIRONMENT

- `git branch --show-current` must return `system-audit`
- `git log --oneline -1` tip should be at `0247677` or later (Phase 2 decision-lock commit)
- Working tree should be clean except pre-existing untracked `docs/smoke-reports/e2e-smoke-2026-04-20T22-09-26.md` (documented orphan)
- Check if PS is running: `ps -eo pid,cmd | grep 'node server/index.js' | grep -v grep`
  - PS may stay up during reads + plan. **Stop it before running any tests** — `kill` the root `concurrently` parent so children cascade, or ask me.

## STEP 5 — VERIFY DOCS VS REPO REALITY

Design docs were file:line-backed on 2026-04-21. For every load-bearing claim this slice depends on, spot-check:

- File paths the design names: confirm they still exist.
- Line numbers the design cites (see STEP 3): re-read; flag any drift.
- DB columns:
  - `sqlite3 server/data/project-studio.db ".schema projects"` — confirm existing columns match the design's assumptions.
  - `.schema project_stage_settings` — verify the column shape (model_override, approval_mode, qa_bug_routing, wireframe_mode, engine_override, model_engine_override, min_tier_override).
  - `.schema authority_rules` — confirm composite unique index from migration 085.
  - `.schema notification_preferences` — confirm scope / project_id / channels_json / muted / severity_floor for the A2 write path.
- The `PUT /api/dex/notification-preferences/project/:id` endpoint — design flagged this needs verifying. Check `server/routes/` for any notification_preferences write endpoint; add if missing.
- `projectService.updateProject()` allowlist shape — P2a extends it; confirm today's field set.

Do not silently adapt when you find drift. Flag it. If the design doc is wrong and you're touching the file in this slice anyway, fix the design doc in the same commit.

## STEP 6 — REPORT AND CONFIRM

Before any code, reply with:

a. **Branch + service state** (one line each: branch, tip SHA, PS running or not, working-tree state).

b. **Spec-vs-repo drift** found, with proposed fix per item. Zero items = acceptable.

c. **§P2x Ships checklist review** — for each sub-item listed in `08-implementation-slices.md` §P2x, confirm whether the backing infrastructure is still present and the design claim still holds.

d. **Open questions** you cannot resolve from docs + repo alone. Phase 2 design is locked so most design questions should have an answer — if not, ask. For P2x implementation choices (file-splitting thresholds, React Query keys, test fixtures, exact test assertions), propose your answer with a one-line reason.

e. **Sub-slice breakdown proposal** — especially for P2a which ships a lot (panel shell + migration + 7 section files + wiring + mount swap). Propose commit sequence. Rule of thumb: migration standalone; panel shell + tabs standalone; each section wiring its own commit; mount-site swap its own commit. Minimum 5-7 commits for P2a.

f. **First commit you propose to start on.**

Wait for me to confirm before coding.

---

## CONTEXT YOU INHERIT

- Branch `system-audit` is local-only; never push without explicit "ship".
- Shipped on this branch: M1, M2, L3, L1, L2, L5a, L5, L6, L8, L7, plus Phase 2 design (docs-only). Commit bodies have full detail.
- **L5a unified resolver is sacred.** `server/services/stageSettings/executionContext.js:42-61` reads from `projects` + `project_stage_settings` + `authority_rules` and returns a typed ExecutionContext. Every execution path calls this. P2a writes to the same tables but MUST NOT change the resolver signature or caller contracts. New columns (`reports_mode`, `qa_block_mode`) are NOT consumed by the resolver in Phase 2 — they sit in rows waiting for Phase 3 sub-slices to wire their specific consumers.
- **Phase 2 decisions locked (2026-04-22):**
  - Open Decision A → A2: reuse existing `notification_preferences` `scope='project'` rows; no new column for notifications; dispatcher already consults.
  - Migration ships 2 nullable columns on `projects`: `reports_mode`, `qa_block_mode`.
  - Smoke preset: autonomy `autonomous` (not `supervised`), timeout 45m (not 30m).
- **Both StageSettingsDialog mount sites** are tracked for retirement. P2a retires only site #1 (`ProjectDetailPage.tsx:568-570`). Site #2 (`ProjectCard.tsx:116-122`) retires at P2d. `rg 'StageSettingsDialog' src/` returning zero matches is the P2e acceptance check.
- **`auto_run_qa_fixes` is a new CEO surface.** The action exists in backend (`stageSettings/constants.js:29`, consulted by `qaRouting.js`) but was NOT previously in frontend `authorityActions.ts`. P2a's QA pill promotes it — no backend resolver change needed, just UI surface.
- **Tests on system-audit:** always stop PS first (`kill` the root `concurrently` parent so the Node server + vite + esbuild children cascade). Run each critical suite in its own `vitest run` invocation — batching hangs the VM. Critical suites likely relevant for P2a: `stage-settings-resolver`, `notification-phase-e`, `qa-block-flow`, `scheduler-plan-gate`, `heartbeat-service`, `project-delete`, `qa-bug-routing`. Plus any new test file P2a adds (migration test, allowlist test).
- **PS definitions rule** (per workspace CLAUDE.md): if this slice adds any new prompt, playbook, validation rule, or governance definition, it MUST land in `os_definitions` via an importer + registry entry. Not inline strings. For P2a risk is low — mostly React + migration + API allowlist extension.
- **Commit hygiene:** `fix(slice-p2X):` prefix (e.g. `fix(slice-p2a):`). Body must list files + line delta + tests run + BEHAVIOUR CHANGE tag when applicable. Local commits only. No push, no PR.

## The team (for context)

- Me (Paul) — CEO; drive Dex via chat in Dex HQ.
- Dex — Chief of Staff at `~/.openclaw/agents/main/`. Reasons + executes via the PS supervisor (ledger / danger-zone / budget gates wrap every tool call).
- Specialists — on-demand engines, NOT OC agents: Knox (architect), Nova (design), Stitch (code quality / wireframe), Stride (engineering), Rift (QA), Echo (publish + ops). Dex picks tier via resolver.
- Autonomy modes: manual / supervised / autonomous / continuous.
- Authority cascade (most-specific first): project+role+action → project+action → role+action → global+action. Default on no match = escalate.
```

---

## Maintenance notes for future sessions

- **When Phase 2 starts shipping implementation slices**, update the "Shipped on this branch" line in the CONTEXT YOU INHERIT section to include `P2a`, `P2b`, etc.
- **When a later slice tip supersedes `0247677`**, update STEP 4's tip-SHA check.
- **After P2e ships**, this file can be archived to a `.archive/` subfolder (it describes a migration that no longer needs kicking off).
- **If the design sub-docs are renumbered or added to**, keep the file list in STEP 1 in sync.
