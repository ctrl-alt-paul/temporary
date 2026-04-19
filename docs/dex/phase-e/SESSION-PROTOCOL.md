# Phase E — Session protocol

**Read this end to end before any code.** This is the operating manual for
every Phase E session. Adapt as Phase E evolves; do not skip sections.

---

## 1. Who's who

| Role | Identity | What they do |
|---|---|---|
| **CEO** | Paul (single-user system) | Sets direction. Approves risky moves. Owns *what* and *why*. |
| **Dex** | Chief of Staff. The main `~/.openclaw/agents/main/` OC agent. | Reasons + chats. Orchestrates everything. Owns *how* and *when*. Has a dual home — see §4. |
| **Specialists** | Six on-demand engines, **NOT OC agents**. Dispatched by Dex per the tier ladder in `agent_config`. | Knox = architect/scaffolding. Nova = design/visual. Stitch = wireframe/quick UI. Stride = engineering (build + integration). Rift = QA/test. Echo = publish/ops/deploy. |

**OC agents directory clarification.** `/home/paul/.openclaw/agents/` contains
several persona directories (`main`, `orchestrator`, `harbourmaster`, `qa`,
`review`, `development`, `documentation`, `finance`, `ideas`,
`market-research`, `operations`, `product-strategy`, `security`,
`technical-architecture`, `ux-ui`). **Only `main/` is used for Project Studio
and the OC workspace this repo lives in.** The rest belong to different OC
workspaces and are unrelated to anything in this codebase. Don't reason about
them. The `02-dex-hq-ui-spec.md` line that says Dex lives at `~/.openclaw/
agents/dex/` is wrong — it's `main/`.

---

## 2. How the business actually works

Cross-checked against the Dex Guide (`src/features/dex/components/DexGuidePanel.tsx`)
and the live code paths.

CEO drives Dex via chat in **Dex HQ** (`/dex` route). Dex is Chief of Staff:

- **Reasons** as the `main` OC agent (persona prompt in `dex_settings.persona_prompt`,
  conversation in `dex_sessions` + `dex_messages`).
- **Executes** via the PS supervisor (`server/services/dex/*`) which wraps every
  tool call through the ledger + danger-zone gate + budget gate before
  dispatching. Heartbeat loop runs in the supervisor (`heartbeatService.js`,
  started from `server/index.js`).

Specialists are dispatched per task. Department → specialist mapping is in
`server/constants/specialistMap.js` (canonical). Tier ladders per specialist
are in `agent_config.tiers_json`. Tier resolver chooses primary engine/model
per task, falls back to a second engine/model on credits outage, drops a tier
on full outage.

### Autonomy modes (per project, on `projects.dex_autonomy_mode`)

| Mode | What Dex does | What queues for CEO |
|---|---|---|
| `manual` | Nothing autonomous. Dex recommends; CEO acts. | Everything. |
| `supervised` | Acts on anything the danger-zone allowlist OR `authority_rules` permits. | Gates, manual-stage deliverables, anything in `never_allowlistable` unless granted per-project. |
| `autonomous` | Free within budget + retry caps + authority cascade. | Hard failures (budget stop, quality-floor veto, repeated retries). |
| `continuous` | Same as autonomous, plus self-initiates the next cycle on project completion. | Same as autonomous. |

**Autonomy mode is a permission ceiling, not a permission grant.** A project
in `autonomous` mode still has `approve_gate` defaulting to `escalate` —
Dex can't advance gates until CEO grants the action via `authority_rules`.

### Authority cascade (resolver in `server/services/dex/authorityService.js`)

Resolution lookup is most-specific first:
`(project + role + action) > (project + action) > (role + action) > (global + action)`.
If nothing matches, default is `escalate` (fail-closed).

Resolutions: `auto` (Dex proceeds), `escalate` (queue CEO),
`block` (reject outright), `log_only` (proceed + log).

CEO governs this from two surfaces:
- **Danger Zone tab** (`DexSettingsPage`) — global defaults (auto/escalate/
  block) for the six CEO-facing actions, plus the coarse tool-permission
  allowlist.
- **Projects tab** (`DexSettingsPage`) — per-project overrides
  (Inherit/Auto/Escalate) for the same six actions, plus per-project tool
  permission overrides, plus scheduling knobs, plus a Stage Settings dialog
  link that opens in-place.

### The Dex Guide

`src/features/dex/components/DexGuidePanel.tsx` is the CEO's living playbook —
"what to say, what Dex does, where results appear, what mode is needed". Seven
categories, ~25 example prompts. **Read it before any non-trivial slice work**
— it's the most concise single source for *how the human-team-business
operates*. Note: the Guide content is hardcoded today; slice 3 moves it to
`os_definitions` so CEO can edit it from the OS-definitions surface.

---

## 3. Hard rules every session must follow

1. **READ THE SPEC BEFORE CODE.** If the spec contradicts what you're about to
   write, the spec wins unless CEO explicitly says otherwise. Explicit CEO
   overrides get recorded as a §4 "CEO-driven deviations" entry in the slice
   doc.

2. **DOCS WILL BE WRONG. Verify against the repo before you code.** Spec authors
   typed what the system *should* be, not what it *is*. Spot-check the
   load-bearing claims a slice makes:
   - `ls` the file paths it names. Slice 2 found `server/routes/projects.js`
     was assumed to exist — it didn't.
   - `Grep` for the functions, constants, routes, components it references.
     Slice 2 found `coding-standards.md` indexed but missing; restored from git.
   - `sqlite3 server/data/project-studio.db ".schema <table>"` for column names.
     Slice 3 spec says column `kind`; the real column is `definition_type`.
   - `systemctl --user is-active mission-control-dev.service` for service
     health.
   When repo reality differs from spec, **update the spec inline in the same
   commit and note it**. Don't silently adapt.

3. **Grep before you write.** Before a new route, service, component, or
   constant, grep for nearby patterns and any duplicate that can be
   consolidated. Slice 2 found `DEPARTMENT_ROLE_MAP` + `SPECIALIST_LABELS`
   duplicated across two server files; lifted into
   `server/constants/specialistMap.js`.

4. **Check branch + service before starting.**
   `git branch --show-current` must return `phase-e-dex-intelligence`.
   `systemctl --user is-active mission-control-dev.service` must return
   `active`. Restart with `systemctl --user restart mission-control-dev.service`
   if not.

5. **Don't merge to main** without CEO say-so. Everything stays on the branch.

6. **Commit per-sub-slice.** Each independently verifiable acceptance criterion
   gets its own commit. No mega-commits — they make revert painful and CEO
   course-corrections expensive.

7. **Ledger every mutation.** New `PUT` / `DELETE` / `POST` routes that change
   DB state call `logAudit(...)` from `server/repos/auditRepo.js`. Gives you
   a revert trail and a CEO-activity feed for free.

8. **Verify end-to-end before each commit.** Typecheck (`npx tsc --noEmit`) +
   the relevant backend tests pass (`npx vitest run <file>`) + dev service
   boots clean + a live curl round-trip against the new endpoint. Skip any
   of these at your peril.

9. **CEO course-corrections are authoritative.** When CEO changes direction
   mid-slice, capture it as a "§4 CEO-driven deviations" subsection in the
   slice doc so the next session reads the story, not just the diff.

10. **If you're not sure, ask.** Slice 2 asked twice (form-extraction option
    A/B/C; which authority toggles to surface). Both saved a revert. Don't
    invent governance — that's spec drift.

11. **No PS definitions hardcoded.** Per `coding-standards.md`, every
    playbook / prompt / validation rule / parser contract / governance
    definition lives in `os_definitions` + an importer. Inline strings in
    services are a rule violation, not a shortcut.

12. **No frontend raw fetches in components.** API calls go through a typed
    service file under `src/services/`. Backend follows the existing route +
    service split.

---

## 4. Session-opening sequence (run every time)

### Step 1 — Read these docs in order
1. `docs/dex/phase-e/SESSION-PROTOCOL.md` (this file).
2. `docs/dex/phase-e/SLICE-INDEX.md` — slice map, drift history, invariants.
3. `docs/dex/phase-e/slice-<NN>-<name>.md` — the slice you're picking up,
   end to end including §3 mistakes and §8 research-first items.
4. Every file listed under §1 "MUST READ FIRST" in that slice doc.
5. `docs/dex/phase-e/open-questions.md` — pending CEO decisions that may
   block your slice.

### Step 2 — Refresh on standards
- `docs/agent-references/coding-standards.md`
- `docs/agent-references/ps-db-schema.md`
- `docs/agent-references/ps-operations.md`
- Any other `agent-references/*.md` flagged by the slice.

### Step 3 — Read the Dex Guide
Open `src/features/dex/components/DexGuidePanel.tsx`. The `CATEGORIES`
constant near the top is the human-readable map of how CEO talks to Dex
and what happens. It anchors your understanding of the business.

### Step 4 — Verify environment
```
git branch --show-current               # → phase-e-dex-intelligence
systemctl --user is-active mission-control-dev.service   # → active
```

### Step 5 — Verify docs vs repo reality
For every load-bearing claim the slice spec makes, spot-check:
- File paths: `ls` or Read the path. If it doesn't exist, flag it.
- Functions/constants/routes: Grep for them. Note duplicates.
- DB columns: `sqlite3 server/data/project-studio.db ".schema <table>"`.
- Existing service patterns: read the nearest sibling service for the
  conventions the slice spec assumes.

### Step 6 — Report and confirm
In your first reply, before any code:
- Report the env state (branch, service).
- Report any spec-vs-repo drift you found, with proposed fixes.
- Confirm with CEO which sub-slice / acceptance criterion to start on.
- List the §8 research-first items you've already done and any open
  questions.

Only then start coding.

---

## 5. Where things live (quick reference)

| Concern | Location |
|---|---|
| Dex persona prompt | `dex_settings.persona_prompt` (DB row) |
| Dex chat sessions / messages | `dex_sessions`, `dex_messages` tables |
| Dex supervisor services | `server/services/dex/*` |
| Toolbelt + tool registry | `server/services/dex/toolRegistry/` |
| Toolbelt invoke route | `POST /api/dex/invoke` (`server/routes/dexInvoke.js`) |
| Authority resolver | `server/services/dex/authorityService.js` |
| Authority CRUD route | `server/routes/dexAuthority.js` |
| Stage approval cascade | `server/services/stageSettingsService.js` `resolveStageApproval` |
| Specialist mapping | `server/constants/specialistMap.js` |
| Tier ladders / agent config | `agent_config` table; `server/services/agentConfigService.js` |
| Tier resolver (Phase E) | `server/services/dex/tierResolverPhaseE.js` |
| Plan builder | `server/services/dex/draftPlanBuilder.js` |
| Plan renderer | `server/services/dex/planRenderer.js` |
| Audit ledger writer | `server/repos/auditRepo.js` `logAudit()` |
| Migrations | `server/db/migrations/` (next free number = `ls | tail -1` + 1) |
| Live DB | `server/data/project-studio.db` |
| Dex HQ Settings UI | `src/features/dex/DexSettingsPage.tsx` + `src/features/dex/settings/*` |
| Dex HQ chat UI | `src/features/dex/DexHqPage.tsx` + `src/features/dex/components/*` |
| Project detail UI | `src/features/project/ProjectDetailPage.tsx`, `StageContent.tsx`, `StageSettingsDialog.tsx` |
| FE service layer | `src/services/*.ts` |

---

## 6. Adapt-as-you-go notes

Append to this section when a session uncovers a rule that should apply
forever after. Keep entries short; link to the commit or PR for context.

- _(no entries yet — slice 3+)_
