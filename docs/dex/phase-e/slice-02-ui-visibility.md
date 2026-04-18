# Slice 02 — UI + visibility pass

**Status:** pending
**Depends on:** slice 1 (shipped `1a546be` + `220f6e4`) — authority wiring + reschedule + plan rationale
**Estimated size:** large (~1.5 days)

## 1. MUST READ FIRST

Authority model + tier resolution + UI parity scope:

- `docs/dex/phase-e/01-authority-model.md` §1–§2 — roles, specialist roster, seed `authority_rules`, per-project override cascade. **Critical.** Understand the resolver precedence before writing the toggle UI.
- `docs/dex/phase-e/03-tier-resolution.md` §1–§4 — what the tier resolver reads + writes. Relevant because the Specialists tab UI edits tier ladders.
- `docs/dex/phase-e/07-ui-parity.md` — the slice 2 scope fragment + the three separate problems (mobile selector, per-message stats, task card engine/model).
- `docs/dex/02-dex-hq-ui-spec.md` §9 — Dex Settings page structure.
- `docs/dex/10c-settings-page.md` §4 — per-project overrides pattern already established.
- `docs/agent-references/coding-standards.md` — 700-line cap, no `any`, design tokens, path aliases, services layer.

## 2. Opening prompt

> Slice 2 on branch `phase-e-dex-intelligence`.
> Read `docs/dex/phase-e/slice-02-ui-visibility.md` in full first, then the spec
> files under MUST READ.
> Confirm: `git branch --show-current` is `phase-e-dex-intelligence`;
> `systemctl --user is-active mission-control-dev.service` is `active`.
> Before any code: ask me which sub-item to start with (Projects tab, Specialists editor, task-card visibility, or backend routes). Do not build all four in one commit.

## 3. Mistakes we made last time — don't repeat

1. **Don't invent new governance mechanisms.** The earlier sessions tried to bolt `approve_gate` into the danger-zone allowlist and invented a `force_manual` stage state. Both were spec drift and got reverted. Per-project Dex authority lives in `authority_rules` only. Stage settings are two-state (auto / manual).
2. **Don't conflate CEO-global engine/model pinning with per-task overrides.** The tier resolver owns engine/model per task. CEO pins via chat at run or task scope — not a global preset. The Projects tab does NOT have a "default engine for this project" field.
3. **Don't skip reading the spec.** Every piece of drift in the last session was preceded by me writing code before reading §01 §2's seed authority table. Open the spec file. Search for the exact action name you're about to add a toggle for.

## 4. What's shipped (context)

- `1a546be` — authority wiring into `resolveStageApproval` + `captureDeliverable` + `reviewDeliverable` auto-advance; per-project reschedule policy; rationaleService; planRenderer settings summary + rationale list.
- `220f6e4` — slice-1 audit fixes: `dex_messages.updated_at` doesn't exist (UPDATE drops it); `buildPlanTask` embeds `role` + `task_type`; `rationaleService` joins array rationales with `;` and maps role→specialist name.

## 5. What this slice ships — acceptance criteria

- [ ] `GET /api/dex/authority-rules?projectId=X` — list all rules (project-scoped + global). Reads `authority_rules` table.
- [ ] `PUT /api/dex/authority-rules` — upsert a rule by `(scope, project_id, role, action)` composite. Body: `{scope, project_id?, role, action, resolution, rationale?}`. Ledgered via `logAudit`.
- [ ] `DELETE /api/dex/authority-rules/:id` — remove a per-project grant. Ledgered.
- [ ] `PUT /api/projects/:id/scheduling` — update `reschedule_buffer_min`, `max_reschedule_attempts`, `scheduling_slot_min`. Validate ranges (buffer ≥ 1, attempts 0–10, slot ≥ 5).
- [ ] New `ProjectsTab.tsx` in Dex HQ Settings. For each project: autonomy mode selector (reuses `set_autonomy_mode` tool), three Dex authority toggles, scheduling fields, inline stage-settings panel. Writes via the routes above.
- [ ] Register the tab in `DexSettingsPage.TABS` + `TabContent` switch. Position: after "Agents", before "Danger Zone".
- [ ] `AgentsTab.AGENT_LABELS` fixed to match phase-e/01 §1 (see §8 below — current labels are wrong for every specialist).
- [ ] Specialist prompt editor **deferred**: flag the design question (prompt-layer composition) in a new `docs/dex/phase-e/open-questions.md` entry. Do NOT ship an editor until CEO answers.
- [ ] Task card (project detail page) + deliverable card show `Specialist · engine/model · duration · cost · [session link]` compact meta line. Pulled from `task_deliverables.department_id` / `model_used` / attempt cost.
- [ ] Tests added (see §7).
- [ ] Typecheck clean, service boots clean, all 12+ touched server modules smoke-import.
- [ ] CEO confirms: can toggle "Dex can advance gates" for a project, set slot=15 / buffer=30 / attempts=2, see the grant appear in the plan-settings summary block when Dex proposes a plan.

## 6. Files you'll touch

### Backend — new routes

- `server/routes/dexSettings.js` or new `server/routes/dexAuthority.js` — authority-rules CRUD. **Research first:** confirm there's no existing route by running `grep -rn "authority-rules\|authorityRules" server/routes/` (verified empty as of `220f6e4`).
- `server/routes/projects.js` — add PUT `/:id/scheduling` handler. **Research first:** find where project updates are written today; extend or add new endpoint.
- `server/services/dex/authorityService.js` — verified 2026-04-18: already exports `resolve()`, `list(filter)`, `get(id)`, `create(input)`, `update(id, patch)`, `remove(id)`. MISSING: `upsertByCompositeKey(scope, projectId, role, action, resolution)` — add this so the Projects tab can write idempotently per grant instead of remembering rule ids.

### Frontend — new Projects tab

- `src/features/dex/settings/ProjectsTab.tsx` — new file, one row per project. Use existing `ProjectDexSettings.tsx` (per-project autonomy widget) as a reference but factor differently — the Projects tab is the master surface, and the project-detail dialog becomes a convenience shortcut.
- `src/features/dex/DexSettingsPage.tsx` — register the new tab.
- `src/features/project/StageSettingsDialog.tsx:64` — extract the stage-settings form into a shared `StageSettingsForm.tsx` so both places render it without divergence.

### Frontend — Agents tab corrections

- `src/features/dex/settings/AgentsTab.tsx` — AGENT_LABELS currently WRONG for every specialist. Correct mapping per phase-e/01 §1:
  - Knox: "Architect — scaffolding, structural work" (was "Engineering")
  - Nova: "Design — visual system, wireframes" (was "Design — visual system, wireframes" — OK)
  - Stitch: "Wireframe / quick UI" (was "QA — test reports, testing" — wrong)
  - Stride: "Engineering — build + integration" (was "Ops — deploy, launch, readme" — wrong)
  - Rift: "QA / test" (was "Planning — specs, task sizing, assessments" — wrong)
  - Echo: "Publish / ops / deploy" (was "Discovery — market, competitive, feature scans" — wrong)
  - Dex: "Orchestrator / Chief of Staff" (current "Orchestrator — coordinates all sub-agents" is fine)
- **Research first:** open `docs/dex/phase-e/01-authority-model.md` §1 table before writing the strings. Copy directly from the spec.

### Frontend — task + deliverable cards

- `src/features/project/StageContent.tsx` (or wherever task cards render — **research first** with `Grep "TaskCard\|task.title"` in `src/features/project/`). Add a compact meta row rendering `Specialist · engine/model · duration · cost · [View session]`.
- Role → specialist mapping lives in `docs/dex/phase-e/01-authority-model.md` Department_role_map section. There's already a `DEPARTMENT_ROLE_MAP` in `server/services/dex/draftPlanBuilder.js`. Consider lifting that constant into `src/shared/specialistMap.ts` so FE + BE can't drift apart.

### Migrations

- None required unless the prompt-editor design decision lands in this slice (it won't — deferred per §5).

### Tests

- `tests/authority-rules-route.test.ts` (new) — GET / PUT / DELETE round-trips. Cover: project-scope write, idempotent upsert, ledgered audit, fail-closed when scope+role+action trio missing.
- `tests/projects-scheduling-route.test.ts` (new) — PUT validates ranges, persists to `projects` table, idempotent.
- Extend `tests/dex-governance-phase-e.test.ts` with: write rule (scope=project, role=dex, action=approve_deliverable_when_stage_manual, resolution=auto), trigger deliverable on a `manual` stage, verify auto-approval fires.

## 7. Tests to add

Run each file **individually** (`npx vitest run tests/<file>`) — the bulk run has a pre-existing parallel DB-init flake documented in START-HERE-TOMORROW.

- `tests/authority-rules-route.test.ts`
- `tests/projects-scheduling-route.test.ts`
- Extended `tests/dex-governance-phase-e.test.ts`

No UI component tests planned — manual CEO sign-off is the acceptance.

## 8. Known gotchas + research-first items

- **authorityService exports (verified 2026-04-18):** `resolve`, `list`, `get`, `create`, `update`, `remove`. Add `upsertByCompositeKey` (covered in §6).
- **Research first:** how does `/api/dex/invoke` `set_autonomy_mode` tool write? The Projects tab reuses that tool for the autonomy mode dropdown (not a raw UPDATE) so the ledger entry is correct. Find the tool definition with `grep -rn "set_autonomy_mode" server/services/dex/toolRegistry/`.
- **Specialist prompt editor deferred.** Don't try to build the editor in this slice. The design question — "does a specialist prompt COMPOSE with the task_type playbook, REPLACE it, or sit ABOVE as role-wide guidance?" — must be answered by CEO in writing first. Paul's concern ("sub-agents need prompts too? I only see Dex's") points at a real gap that's its own slice.
- **Tier-downgrade authority rule.** Spec seed (§01 §2 table) has `(global, dex, tier_downgrade, auto)`. A per-project grant with `resolution=escalate` means CEO wants to TIGHTEN this for high-risk projects. Make sure the toggle lets CEO do both directions (grant OR re-escalate).
- **Authority service cache.** `authorityService.resolve` may cache internally. **Research first:** check if writes invalidate. If not, add cache invalidation on upsert/delete.
- **Department → specialist mapping drift risk.** Backend has `DEPARTMENT_ROLE_MAP` in `draftPlanBuilder.js`. If UI reimplements this mapping inline, FE and BE will drift. Lift into a shared constant (`src/shared/specialistMap.ts` mirrored to `server/constants/specialistMap.js`) or read via an API endpoint.
- **Stage-settings form extraction.** The project-detail page (`StageSettingsDialog.tsx:64`) and the Projects tab both render the same form. Extract to `StageSettingsForm.tsx` and wrap it in dialog chrome at both call sites. Don't duplicate the form.
- **Don't add inline plan action buttons in this slice.** That's §09 UI parity. This slice is Projects tab + Specialists labels + task-card meta line.
