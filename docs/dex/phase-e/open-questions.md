# Phase E — Open questions

Questions flagged by a slice that need CEO decision before the associated
work can start. Keep this file lean — entries come in, entries come out.

---

## 1. Specialist prompt layering — **RESOLVED 2026-04-19**

**Surfaced by:** slice 2 (UI + visibility)
**Raised:** 2026-04-18
**Resolved:** 2026-04-19 (CEO decision during slice 5 scoping)
**Status:** closed — implementation landed in slice 5

**Resolution (CEO, 2026-04-19):** persona **composes** with the task-type
prompt. Persona is role-wide identity and loads on every task the
specialist runs. Task-type prompts are role-play for a specific kind of
work (review, feature, scaffolding, etc.) and layer on top. **Task-type
wins on disagreement** — most-specific rule, same shape as the authority
cascade. Per-task context (project path, tasks, deliverables) is auto-
injected by code, not editable.

**Scope:** applies to all 6 specialists identically (Stitch, Rift, Nova,
Stride, Knox, Echo). Dex keeps its existing single persona editor, now
surfaced in the same "Personas & Prompts" tab as the specialists.

**Implementation:** slice 5 (combined with what would have been slice
5.5 — prompt editor UI). Personas stored as `persona/{agent}` rows in
`os_definitions`; task-type prompts stored as
`task-prompt/{agent}/{task_type}` rows. Loader helper is a single shared
`loadPrompt(key, fallback)` util in `server/services/promptLoader.js`.

**Owner (original):** CEO (Paul)

---

## 2. Stage coupling — out-of-stage tasks are orphaned

**Surfaced by:** slice 5 live smoke test (Gloworm review, 2026-04-19)
**Raised:** 2026-04-19
**Status:** open — no code until a proper plan is made

**The symptom:**
Dex reviewed Gloworm (stage: `maintain`) and filed an "implement ghost
mode" task at `stage='build'`. The scheduler's `checkPlanGate` refuses
to dispatch any task where `project.stage > task.stage` (the
`stage_already_past` rule). A build-stage task on a maintain-stage
project is permanently unrunnable through the normal pipeline, and the
task row is also not in `work_queue` — it's orphaned in `tasks`.

**The deeper gap:**
The pipeline assumes tasks are steps toward the current stage gate. It
has no concept of *reactive work on an already-shipped project*. Real
use cases hit this immediately:

| Project state | Review finds | What CEO wants |
|---|---|---|
| `maintain` | "typo in README" | Do it now; don't regress stages |
| `maintain` | "implement ghost mode" | Start a v2 build cycle formally |
| `launch` | "QA coverage gap" | Loop back to test stage |
| `test` | "design inconsistency" | Send back to design (works today) |
| `build` | "idea for next version" | Proposal for later, not a task now |

**Candidate approaches (no decision yet):**

1. **Reactive execution mode** — new `tasks.execution_mode` column
   (`pipeline` | `reactive`); reactive tasks bypass `checkPlanGate`,
   don't need predecessors, don't advance gates. Review-generated
   tasks default to `reactive`.
2. **New dev cycle flow** — new `start_next_cycle` tool rewinds
   `project.stage` to `build` and materialises a plan of related
   proposals into a full pipeline run.
3. **Severity-aware routing** — review findings >~20-line fix become
   proposals, not tasks. CEO upgrades multiple related proposals into
   a new cycle.

Options 1–3 are complementary, not exclusive. The right answer is
probably a mix.

**What a good plan covers:**
- Reactive vs pipeline split at the task level.
- How "new cycle" project-state-rewind works without losing history.
- UI surface for CEO to see reactive work separate from pipeline work.
- Default routing rules from review findings into the right lane.
- Migration of existing orphaned tasks (there's one right now:
  Gloworm ghost-mode task `9fd07e83`).

**Needs:**
- Proper design session (could produce a sibling spec in
  `docs/dex/phase-e/`).
- Then a dedicated slice doc.

**Owner:** CEO (Paul)

---

## 3. Reviews cover all project stages, not just completion

**Surfaced by:** slice 5 live smoke test (2026-04-19)
**Raised:** 2026-04-19
**Status:** open — design needed alongside open question #2

**The observation:**
Reviews aren't only a completion/maintain-stage thing. CEO may ask to
review a project at any stage — spec, design, build, test, launch,
maintain, grow. The review output (tasks + proposals) has to route
into the right place for each stage:

- Review during `build` → findings are in-scope for the current build
  plan; tasks feed the current pipeline.
- Review during `test` → findings may trigger `send_back_stage` to
  design/build.
- Review during `launch` → findings either block the launch (critical)
  or get deferred to post-launch reactive work.
- Review during `maintain` / `grow` → findings fit the reactive /
  new-cycle model from open question #2.

**Why it matters:**
Slice 5 only implemented the "review the whole project, route findings
to tasks/proposals" flow. It doesn't know about the stage-aware
routing above. Reviews in the middle of a pipeline might currently
file tasks that don't match the current stage and create the same
orphaned-task problem as #2.

**Candidate approach:**
Pass the project's current stage into the review prompts so
specialists know what kind of findings are actionable now vs. deferred.
Dex's filter step would then route findings per stage:

- Findings matching the current stage → real tasks in that stage.
- Findings for earlier stages → `send_back_stage` suggestion.
- Findings for later stages → proposal, not task.
- Findings unrelated to the pipeline → reactive or proposal, depending
  on severity.

This is tightly coupled to open question #2 — solve both together.

**Needs:**
- Combined design session with open question #2.
- Sibling spec + slice.

**Owner:** CEO (Paul)

---

## 4. Codex CLI not wired for project tasks

**Surfaced by:** smoke harness migration 091 (2026-04-20) — initial attempt to pin smoke tasks to Codex CLI + gpt-5.4 revealed the CLI path isn't executing tasks correctly in this workspace.
**Raised:** 2026-04-20
**Status:** open — needs investigation before codex can be used as an engine for project tasks

**The symptom:**
When `tasks.engine_override='codex'` is set, the dispatch routes to `runCliGenericTask` / `runCliEngineeringTask` which spawns `codex exec --json --full-auto --model <model> …`. CEO observed this doesn't work end-to-end for project tasks — specific failure mode TBD (transcript? sandbox? auth? prompt shape?). Openclaw + gpt-5.4 works via the gateway path, so the LLM/model is fine; the gap is CLI plumbing.

**Why it matters:**
- Codex is one of four engines advertised in the tier ladder (tiers_json for knox/nova/stitch/stride all have `{engine:'codex'}` at tier-2).
- Any project Dex routes to tier-2 on those specialists silently falls to something else (or fails) until this is fixed.
- Blocked the smoke-harness codex pin; flipped to openclaw in migration 092 as a workaround.

**Needs:**
- Reproduce: create a one-off project with `engine_override='codex'` on a spec task; watch the transcript + exit code.
- Check `cliEngineService.spawnTask` auth + sandbox + system-prompt-file path for codex specifically (the claude-code path is more exercised).
- Check `codexEngine.parseStreamResult` vs actual codex 0.118.0 JSONL output — schema may have drifted.
- Check whether `OPENAI_API_KEY` or `~/.codex/config.toml` is present and valid.

**Owner:** CEO (Paul) — surface to next slice after 06.5, before any slice assumes codex as a routing target.
