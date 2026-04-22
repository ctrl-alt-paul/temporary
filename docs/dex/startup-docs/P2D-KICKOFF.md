# P2D-KICKOFF — Phase 2 slice P2d (soft-deprecate Dex HQ Projects tab + remove StageSettingsDialog site #2)

**What this file is.** A reusable session-start prompt for picking up **P2d** — the fourth of five Phase 2 implementation slices. Paste the block below into a new Claude Code session. This file sits alongside `SESSION-KICKOFF.md` (which was the P2a template) and replaces it as the "what's next" pointer.

**When to use.** At the start of a fresh session to implement P2d. P2a / P2b / P2c are all shipped; the design docs in `docs/dex/phase-2-projects-settings/` are still the source of truth for WHAT to build. This prompt forces the research-first gate so the implementation agent verifies the design hasn't drifted against the repo before writing any code.

**Per-slice ceremony** (locked 2026-04-22):
- ~~P2a = full plan-mode cycle~~ ✅ shipped
- ~~P2b = short plan cycle~~ ✅ shipped
- ~~P2c = skip plan, execute directly~~ ✅ shipped
- **P2d = short plan cycle** ← this file
- P2e = skip plan, execute directly (deletion sweep)

---

## The prompt — copy-paste below this line

```
Starting P2d — short plan-mode cycle per design ceremony

We're continuing Phase 2 ProjectSettingsPanel work on branch `system-audit`.

Working directory: `/home/paul/.openclaw/workspace/projects/mission-control`

For open questions you cannot resolve from docs + repo alone, provide recommendations with a one-line reason per question. Investigate drift yourself — do NOT ask me to verify facts you can check. Reports in plain English, numbered questions, recommendations per question, concrete examples for abstract claims. Audit your own diff for hardcoded business values before every commit — if a threshold, cadence, retention window, or user-facing copy-number isn't in `dex_settings` with a UI surface, it's a defect.

THE SLICE TO PICK UP:

**P2d** — Soft-deprecate Dex HQ > Projects tab + remove the `StageSettingsDialog` mount at `ProjectCard.tsx:116-122` (site #2). Rewrite the tab as a read-only "Projects overview" (name + autonomy badge + last-activity + deep-link into the new `ProjectSettingsPanel`). Keep a `?legacy=1` escape URL for regression rollback. Prune orphaned sub-components whose only consumer was the old card.

Per-slice ceremony (locked 2026-04-22):
- P2a = full plan-mode cycle       (shipped)
- P2b = short plan cycle           (shipped)
- P2c = skip plan, execute directly (shipped)
- P2d = short plan cycle            ← YOU
- P2e = skip plan, execute directly (deletion sweep)

Do not write any code, run any test, or make any commit until you have completed every step below and reported back to me. Per-concern commits only. Never bundle multiple acceptance criteria into one commit.

---

## STEP 1 — READ THESE DOCS IN ORDER, IN FULL

Phase 2 design (build spec — CEO-approved, locked; source of truth for WHAT to build):
1. `docs/dex/phase-2-projects-settings/00-index.md` — overview + locked decisions + per-slice ceremony
2. `docs/dex/phase-2-projects-settings/01-context-and-goals.md` — why + success criteria + non-goals
3. `docs/dex/phase-2-projects-settings/02-panel-architecture.md` — shared component shape, two entry points, sub-component layout
4. `docs/dex/phase-2-projects-settings/03-pills.md` — all 7 pills (now 7th = auto_run_qa_fixes in 'qa' group per 2026-04-22 CEO direction)
5. `docs/dex/phase-2-projects-settings/04-presets.md` — 4 bundles; orthogonal to P2d
6. `docs/dex/phase-2-projects-settings/05-migration.md` — **P2d's playbook lives here.** §Slice sequence §P2d + parity checklist for ProjectsTab / ProjectCard lifts
7. `docs/dex/phase-2-projects-settings/06-backend-contract.md` — no backend change in P2d; read for context
8. `docs/dex/phase-2-projects-settings/07-phase-boundaries.md` — Phase 2 storage vs Phase 3 resolver wiring
9. `docs/dex/phase-2-projects-settings/08-implementation-slices.md` — **your slice's §P2d section** — ships list, acceptance, deps

Audit + branch state:
10. `docs/audit/system-concerns/modularity-map.md` — shipped slices incl. P2a / P2b / P2c / P2a-follow-ups rows. `system-audit` tip at time of writing was `7ef3924`.
11. `docs/audit/open-issues.md` — active concerns (#003, #004 residual, #012, #001b residual are Phase 3 not P2d; #017 `max_concurrent_agents` is orthogonal; nothing blocks P2d)

The design docs were file:line-backed on 2026-04-21 and refreshed through the P2a / P2b / P2c commit tail. Code may have drifted since. Flag drift; don't silently adapt.

## STEP 2 — REFRESH ON STANDARDS + LOAD MEMORY

On VM (not in the PS folder):
- `/home/paul/.openclaw/workspace/docs/agent-references/coding-standards.md` — mandatory before any code
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-db-schema.md` — verify if you touch queries
- `/home/paul/.openclaw/workspace/docs/agent-references/ps-operations.md` — only if you touch toolbelt paths (P2d shouldn't)

Memory (`~/.claude/projects/-home-paul/memory/`):
- `MEMORY.md` — index
- `project_system_audit_branch.md` — operational history (now includes P2a → P2b → P2c + all P2a follow-ups)
- `feedback_test_run_isolation.md` — **critical for tests**: stop PS first; run each suite one at a time
- `feedback_audit_hardcoded_values.md` — business values must live in `dex_settings` with UI surface
- `feedback_fix_it_once.md` — full scope in one slice
- `feedback_investigate_dont_ask.md` — verify yourself, don't ask CEO
- `feedback_report_format.md` — plain English, numbered questions, recommendations, examples

## STEP 3 — READ THE EXISTING SURFACES THIS SLICE REPLACES / REUSES

P2d rewrites the Dex HQ > Projects tab. The panel exists (P2a) and works via two entry points (P2a = project detail page, P2c = Dex HQ chat gear). P2d makes this tab a lightweight overview rather than a duplicate editing surface.

Frontend:
- `src/features/dex/settings/ProjectsTab.tsx` — **the file you rewrite.** Today it renders a `<ProjectCard>` per project with full editing (autonomy + authority + scheduling + tool allowlist + nested `StageSettingsDialog` mount at site #2). Target: read-only overview + deep-link to `ProjectSettingsPanel`.
- `src/features/dex/settings/ProjectCard.tsx` — **today's per-project card.** Renders `AuthoritySection` (now uses shared `AuthorityRow` + `autoRunQaFixesLockedByForceManual` constraint — P2a follow-up `c77dfb4`), `ToolPermissionsSection` (extracted to shared at `c77dfb4`), `SchedulingSectionWrapper`, `AutonomySelect`, `CardHeader` with the `StageSettingsDialog` mount site #2 at lines 116-122. **Two options for P2d:** (a) delete ProjectCard + render the new overview inline in ProjectsTab; (b) keep ProjectCard reachable behind `?legacy=1` as rollback insurance per the design. 05-migration.md §P2d says option (b) — keep as insurance, delete at P2e. Read both paths.
- `src/features/project/StageSettingsDialog.tsx` — 858 lines, still on disk. P2d removes its mount at `ProjectCard.tsx:116-122` (site #2). Site #1 was swapped in P2a; site #3 (the P2a panel footer "Open legacy dialog" escape hatch) stays until P2e. `rg 'StageSettingsDialog' src/features/dex/` must return zero after P2d.
- `src/features/project/settings/ProjectSettingsPanel.tsx` — the replacement. Takes `projectId` + `onClose` props. P2d's deep-link URL should route to `/projects/:id` and optionally pre-open the panel via a URL param (design suggests `?settings=open` but that's a proposal, not locked — confirm with CEO or pick one).
- `src/features/dex/settings/authorityActions.ts` — `AUTHORITY_ACTIONS` + `AUTHORITY_GROUPS` now include the 7th action (`auto_run_qa_fixes` in `qa` group — 2026-04-22 per CEO direction).
- `src/features/dex/settings/AuthorityRow.tsx` — shared authority row with `constraint` prop (P2a follow-up `c77dfb4`) + `globalBlockLockout` + `projectRowIgnored` states (`234b0b4`, `7ef3924`). Don't reimplement; reuse.
- `src/features/dex/settings/ToolPermissionsSection.tsx` — shared extraction from ProjectCard (P2a commit `ef27bdf`). Used by both ProjectCard (variant='card') and DangerZoneSection (variant='flush').
- `src/features/project/settings/authorityConstraints.ts` — shared constraint helpers module (P2a follow-up `c77dfb4`). Read if P2d's overview renders any authority state.

Routing:
- `src/app/App.tsx` (or wherever routes live) — confirm how project detail page is addressed (`/projects/:id`). If P2d introduces `?settings=open`, verify how query params are read in ProjectDetailPage — or just navigate to the panel button and let CEO click.

Backend:
- **No backend change in P2d.** The deep-link is pure frontend routing. The `?legacy=1` escape (if chosen) is also frontend-only.

## STEP 4 — VERIFY ENVIRONMENT

- `git branch --show-current` must return `system-audit`
- `git log --oneline -1` tip should be at `7ef3924` or later (Option B hard-floor commit)
- Working tree should be clean except pre-existing untracked `docs/smoke-reports/e2e-smoke-2026-04-20T22-09-26.md` (documented orphan)
- Check if PS is running: `ps -eo pid,cmd | grep 'node server/index.js' | grep -v grep`
  - PS may stay up during reads + plan. **Stop it before running any tests** — `kill` the root `concurrently` parent so children cascade, or ask CEO.

## STEP 5 — VERIFY DOCS VS REPO REALITY

Spot-check:
- `ProjectsTab.tsx` line count + shape — confirm the file still imports from `ProjectCard` as design expects.
- `ProjectCard.tsx:116-122` (site #2) still exists — `grep -n 'StageSettingsDialog' src/features/dex/settings/ProjectCard.tsx`. Post-P2d this grep must return zero.
- `/dex/read/projects` endpoint — used by today's ProjectsTab for project listing. Confirm shape includes `dex_autonomy_mode` + `updated_at` or similar "last activity" signal for the new overview.
- `AuthorityRow` + `ToolPermissionsSection` + `authorityConstraints.ts` — all shared (P2a follow-ups). P2d should NOT duplicate their logic. If you end up with an orphaned authority pill in the new overview, revisit.
- How to open the panel from the overview — is there a `/projects/:id?settings=open` convention today, or will P2d invent one? Check `ProjectDetailPage.tsx` for any `searchParams.get('settings')` lookup; if absent, P2d either:
  1. Adds a tiny URL-param reader to ProjectDetailPage, OR
  2. Just deep-links to `/projects/:id` and lets CEO click the Settings breadcrumb button.
  Option 2 is lower-risk; propose 2 unless CEO asks for 1.

Do not silently adapt when you find drift. Flag it. If the design doc is wrong and you're touching the file in this slice anyway, fix the design doc in the same commit.

## STEP 6 — REPORT AND CONFIRM

Before any code, reply with:

a. **Branch + service state** (one line each: branch, tip SHA, PS running or not, working-tree state).

b. **Spec-vs-repo drift** found, with proposed fix per item. Zero items = acceptable.

c. **§P2d Ships checklist review** — for each sub-item listed in `08-implementation-slices.md` §P2d, confirm whether the backing infrastructure is still present and the design claim still holds. Expected items: ProjectsTab rewrite, site-#2 mount removal, `?legacy=1` escape, orphan pruning.

d. **Open questions** you cannot resolve from docs + repo alone. Specifically:
   - **Deep-link URL convention** — plain `/projects/:id` or `/projects/:id?settings=open`? My recommendation: plain `/projects/:id` (Option 2 above) unless CEO wants one-click panel open. One-line reason.
   - **Orphan pruning scope** — which sub-components drop when ProjectCard is soft-deprecated? `AuthoritySection`, `SchedulingSectionWrapper`, `AutonomySelect` in ProjectCard live on behind `?legacy=1`. Confirm nothing else imports them.
   - Anything else.

e. **Sub-slice breakdown proposal**. Rule of thumb: rewrite standalone; orphan prune standalone; site-#2 removal bundled with the rewrite since they're the same file.

f. **First commit you propose to start on.**

Wait for me to confirm before coding.

---

## CONTEXT YOU INHERIT

- Branch `system-audit` is local-only; never push without explicit "ship".
- Shipped on this branch: M1, M2, L3, L1, L2, L5a, L5, L6, L8, L7, plus Phase 2 full implementation (P2a + follow-ups + P2b + P2c). Commit bodies have full detail.
- **L5a unified resolver is sacred.** `server/services/stageSettings/executionContext.js:42-61` is untouched by every Phase 2 slice. P2d is frontend-only and does not approach it.
- **Phase 2 decisions locked:**
  - Open Decision A → A2: notification preferences via `notification_preferences` rows with `scope='project'`.
  - Migration 094 shipped 2 nullable columns on `projects`: `reports_mode`, `qa_block_mode`.
  - Migration 095 shipped `workflow_presets` seed in `dex_settings`.
  - Smoke preset: autonomy `autonomous`, timeout 45m.
  - **auto_run_qa_fixes is the 7th CEO-governable authority action** (CEO direction 2026-04-22). Sits in `qa` group on General pill + Projects tab + Danger Zone.
  - **Global `block` is a HARD floor** (Option B, 2026-04-22). Backend resolver short-circuits; projects cannot bypass. `auto` + `escalate` at global stay as soft defaults.
  - **Standardised UI constraint pattern** via `authorityConstraints.ts` + `Constraint` prop on `AuthorityRow`. If P2d renders any authority/stage state, use the helpers; don't invent.
- **StageSettingsDialog mount sites tracked for retirement:**
  - Site #1 — `ProjectDetailPage.tsx:568-570` — retired in P2a (now `ProjectSettingsPanel` in a Modal).
  - Site #2 — `ProjectCard.tsx:116-122` — **retires in P2d**.
  - Site #3 — `ProjectSettingsPanel` footer "Open legacy dialog" escape hatch — retires in P2e.
  - `rg 'StageSettingsDialog' src/` must return zero at P2e acceptance.
- **Shared primitives to reuse (P2a follow-ups):**
  - `AuthorityRow` (with optional `constraint` prop — lock/override/global-block semantics baked in).
  - `ToolPermissionsSection` (with `variant='card' | 'flush'`).
  - `authorityConstraints.ts` helpers (`autoRunQaFixesLockedByForceManual`, `stageApprovalOverriddenByAuthority`, `qaBugRoutingOverriddenByAuthority`).
- **Tests on system-audit:** always stop PS first. Run each critical suite in its own `vitest run` invocation. Critical suites likely relevant for P2d: `authority-service`, `authority-rules-route`, `stage-settings-resolver`, `workflow-presets`, `apply-preset-route`, `qa-block-flow`, `notification-phase-e`, `project-delete`, `heartbeat-service`. Plus any new test P2d adds (probably none — UI rewrite).
- **PS definitions rule** (per workspace CLAUDE.md): if P2d adds any new prompt, playbook, validation rule, or governance definition, it MUST land in `os_definitions`. Not applicable to P2d (pure UI rewrite).
- **Commit hygiene:** `fix(slice-p2d):` prefix. Body must list files + line delta + tests run + BEHAVIOUR CHANGE tag when applicable. Local commits only. No push, no PR.

## Expected acceptance gates for P2d

From 08-implementation-slices.md §P2d:

- Dex HQ > Projects tab shows read-only overview (name + autonomy badge + last-activity timestamp).
- Clicking any per-project link opens the new panel with the correct project.
- `?legacy=1` still reachable in case of regression.
- `rg 'StageSettingsDialog' src/features/dex/` returns zero matches (site #2 gone).

## The team (for context)

- Me (Paul) — CEO; drive Dex via chat in Dex HQ.
- Dex — Chief of Staff at `~/.openclaw/agents/main/`. Reasons + executes via the PS supervisor.
- Specialists — on-demand engines: Knox (architect), Nova (design), Stitch (code quality / wireframe), Stride (engineering), Rift (QA), Echo (publish + ops).
- Autonomy modes: manual / supervised / autonomous / continuous.
- Authority cascade (most-specific first): project+role+action → project+action → role+action → global+action. Default on no match = escalate. **Exception: global `block` short-circuits — 2026-04-22, Option B.**
```

---

## Maintenance notes for future sessions

- **After P2d ships**, create `P2E-KICKOFF.md` in this folder using the same template, updating STEP 3 to point at the final deletion sweep. Archive this file to a `.archive/` subfolder.
- **If the design sub-docs are renumbered or added to**, keep the file list in STEP 1 in sync.
- **If the branch is squash-merged or rebased**, update the tip-SHA reference in STEP 4.
