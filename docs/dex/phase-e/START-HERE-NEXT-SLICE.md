# SLICE 2 handoff — UI + visibility pass

**Branch:** `phase-e-dex-intelligence` (52 commits ahead of main)
**Spec anchor:** phase-e/01 authority model + phase-e/07 UI parity

Slice 1 shipped as commit `1a546be`. This file is the hand-off for slice 2 so a fresh session can pick up cleanly.

---

## What slice 1 already shipped (backend only — no UI yet for the new concepts)

- Migration 084: `projects.reschedule_buffer_min` (default 30), `projects.max_reschedule_attempts` (default 2), `work_queue.reschedule_attempts`, `dex_settings.plan_rationale_mode` (default `'cached'`).
- `stageSettingsService.resolveStageApproval` now consults `authorityService.resolve` first (per-project `approve_deliverable_when_stage_manual` rule can override stage=manual). Allowlist no longer governs deliverable/gate approval. Stage=auto still auto-approves unconditionally.
- `orchestratorService.captureDeliverable` + `reviewDeliverable` auto-advance consult `approve_gate` authority rule before calling `directAdvance`.
- `schedulerService.checkPlanGate` extended: when predecessor isn't `done`, push `scheduled_at + next_run_at` forward by `reschedule_buffer_min`, bump `reschedule_attempts`. After `max_reschedule_attempts` exhausted, PAUSE this row + all remaining plan siblings + emit `plan.paused_reschedule_exhausted`.
- New `rationaleService` (modes: `off`/`cached`/`fresh`). Rule-based rationales embedded synchronously in the plan markdown; if mode ≠ `off`, a background LLM refresh patches the chat message body after completion.
- `planRenderer` renders a settings-summary block above the task table showing autonomy mode, slot min, reschedule policy, and the three authority grants in plain English. Per-task rationale sub-list rendered below the table.

## What's still missing (slice 2 — this file's scope)

### 1. Projects tab (Dex HQ Settings → new tab)

Lives at `src/features/dex/settings/ProjectsTab.tsx`. Per-project config in one place so CEO doesn't have to open each project detail page.

For each project row:

- **Autonomy mode** (manual / supervised / autonomous / continuous) — reuse existing `invokeTool('set_autonomy_mode', …)`.
- **Authority toggles** — three rules, written to `authority_rules` via a new route:
  - "Dex can approve deliverables on manual stages" → rule `(scope=project, role=dex, action=approve_deliverable_when_stage_manual, resolution=auto)`
  - "Dex can advance pipeline gates" → rule `(scope=project, role=dex, action=approve_gate, resolution=auto)`
  - "Dex can downgrade tiers within floor" → rule `(scope=project, role=dex, action=tier_downgrade, resolution=auto)` (this one is already auto globally; per-project override can re-escalate for high-risk projects)
- **Scheduling** — `reschedule_buffer_min`, `max_reschedule_attempts`, `scheduling_slot_min` — new route to write `projects` columns.
- **Stage settings panel** — replicate `StageSettingsDialog` content (auto/manual per stage). Reuse the existing `StageSettingsDialog` component or factor its form into a shared `StageSettingsForm` that both places render.

Register in `DexSettingsPage.TABS` and `TabContent` switch (after "Agents", before "Danger Zone").

### 2. Specialists prompt editor — extend AgentsTab

Current `AgentsTab.tsx` already has tier ladders + concurrency caps. Missing:

- **System prompt per specialist.** Agent_config currently has NO system_prompt column. Decision needed: add column via migration 085 OR store in dex_settings keyed by `specialist_prompt.<agent_key>` OR use an `os_definitions` row per agent (aligned with §13 Dex Guide maintenance).

  **Recommendation:** use `os_definitions` rows (`kind='specialist_prompt'`, one per agent_key). Aligns with the spec direction that governance moves to OS definitions. Editable via `/settings/os-definitions`.

  Defer the migration + spec decision to CEO — flag as "needs design".

- **Fix `AGENT_LABELS`** to match phase-e/01 §1: Knox=Architect/scaffolding, Nova=Design, Stitch=Wireframe, Stride=Engineering, Rift=QA, Echo=Publish. The current labels mismatch the spec.

### 3. Task card + deliverable card visibility

Paul wants to see "who completed which task" without opening the session viewer. The data exists:

- `task_deliverables.department_id` → maps to specialist via role (engineering→Stride, design→Nova, qa→Rift, product→Echo).
- `task_deliverables.model_used` → engine + model string.
- `task_run_attempts` has per-attempt cost + session_key.

Add a compact meta row under each task card on the project detail page: **"Nova · claude-code/sonnet · 8m · $0.12 · [View session]"**. Reuse existing data — no new API needed.

### 4. Backend routes needed

- `GET /api/dex/authority-rules?projectId=X` — list rules scoped to project. Already exists? Check `server/routes/dexSafety.js`.
- `PUT /api/dex/authority-rules/:id` — upsert a rule. New route.
- `DELETE /api/dex/authority-rules/:id` — remove a grant. New route.
- `PUT /api/projects/:id/scheduling` — update `reschedule_buffer_min` / `max_reschedule_attempts` / `scheduling_slot_min`. Check if existing project update accepts these fields.

## Open design question

**Specialist prompt layer** vs task_type playbooks — phase-e/01 introduces specialists as a role layer above playbooks, but the current implementation runs tasks through task-type playbooks directly (docs/project-studio/playbooks/{department}/{type}.md). The prompt question is: does a specialist prompt COMPOSE with the task-type playbook (prepend/append), REPLACE it, or sit ABOVE it as role-wide guidance?

This is a spec-extension question the CEO needs to answer before the Specialists prompt editor is meaningful. Paul's concern ("do sub agents need prompts too? I only see the one for Dex") points at a real gap. Flag for CEO design review before building the editor.

## Tests to add in slice 2

- `tests/authority-rules-route.test.ts` — PUT/DELETE round-trip, project scope resolution.
- `tests/projects-tab-route.test.ts` — scheduling update route.
- Extend `dex-governance-phase-e.test.ts` with an end-to-end: set rule → trigger deliverable → verify auto-approve fires.

## Known carryover from earlier slices

- Pre-existing `phase5-orchestrator.test.ts > should have 18 migration files` fails (expects 18, actual now 84) — flagged since START-HERE-TOMORROW; not ours.
- The background LLM rationale refresh emits a `chatCompletion` log line during test runs; it's non-blocking but visible. Consider gating by `NODE_ENV !== 'test'` if the log becomes noisy.
