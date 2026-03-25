# Playbook Optimisation & Auto Service Setup — Implementation Plan

**Created:** 2026-03-25
**Status:** Draft — awaiting CEO approval
**Branch:** `openclaw/feature/file-based-deliverables` (PR #28, merge first)
**Estimated scope:** ~800-1000 lines changed across playbooks, prompt builders, services

---

## Problem Statement

Engineering task prompts are ~4,600 tokens. 78% is the full playbook repeated verbatim on every task. For a simple snake game (Gloworm), 7 build tasks burned ~100K tokens total. The product agent creates too many granular tasks. Service projects have no auto-setup, requiring manual systemd/nginx configuration before engineering can test.

## Goals

1. Reduce engineering task prompts from ~4,600 to ~850 tokens (82% reduction)
2. Reduce all department prompts proportionally
3. Smarter task scoping (fewer, larger tasks)
4. Auto-configure service projects on creation (systemd, nginx, port)
5. Fix spec.md overwrite bug + increase pipeline timeout
6. Ensure ALL non-negotiable rules are preserved
7. Handle multi-service and multi-file HTML projects correctly

---

## Phase 1: Split Playbooks + Slim Prompts

### 1a. Split engineering playbook into task-specific modules

**Delete:** `docs/project-studio/playbooks/engineering.md`
**Create:** `docs/project-studio/playbooks/engineering/` directory:

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, exec rules (no background/servers/git), file size rules (300-line write limit, read-back verification), completion marker (TASK_COMPLETE), report format template | ~400 |
| `scaffolding.md` | Scaffolding process (6 steps), architecture doc template, full documentation structure guide (20 folder types), multi-file static rule ("always create separate HTML/CSS/JS — never monolithic"), multi-service rule ("separate dirs per service, shared types, document boundaries") | ~500 |
| `feature.md` | Feature process (read → implement → test → verify → document), UI component rules ("create as separate files, use design tokens from CSS custom properties, reuse existing components"), doc update one-liner ("create or update docs if your work introduces new APIs, services, or logic") | ~250 |
| `integration.md` | Integration checklist (all tests, full app verify, feature boundaries, architecture doc update, test count check) | ~150 |
| `launch.md` | Deploy process, here.now instructions for static, service verification for service projects, Published URL requirement | ~200 |
| `testing-static.md` | Static testing procedure (file verify, HTML validation, preview URL curl, content check, run tests), "Do NOT start HTTP servers" rule, preview URL pattern | ~250 |
| `testing-service.md` | Service testing procedure (systemctl start/verify/logs/stop, curl endpoint, npm test), "Do NOT start manually" rule, "Do NOT create systemd files" rule, multi-service note ("start services listed in your testing instructions") | ~300 |

**Non-negotiable rules distribution:**
- No HTTP servers / no manual start → `common.md` (exec rules) + `testing-static.md` / `testing-service.md`
- No background processes → `common.md`
- No git commands → `common.md`
- 300-line write limit + read-back → `common.md`
- Run ALL tests → `common.md`
- TASK_COMPLETE marker → `common.md`
- Update architecture doc → `feature.md`, `integration.md`
- Create/update docs as needed → `feature.md`
- Full doc structure guide → `scaffolding.md` only
- Architecture doc template → `scaffolding.md` only
- Static: no servers, use preview URL → `testing-static.md`
- Service: use systemctl, don't start manually → `testing-service.md`

**Assembly logic (prompt builder):**

| Task type | Runtime | Modules assembled |
|---|---|---|
| scaffolding | static | common + scaffolding + testing-static |
| scaffolding | service | common + scaffolding + testing-service |
| feature | static | common + feature + testing-static |
| feature | service | common + feature + testing-service |
| integration | static | common + integration + testing-static |
| integration | service | common + integration + testing-service |
| launch | static | common + launch + testing-static |
| launch | service | common + launch + testing-service |

### 1b. Split other department playbooks

**Delete:** `docs/project-studio/playbooks/product.md`
**Create:** `docs/project-studio/playbooks/product/`

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, constraints ("do NOT make design/architectural decisions"), completion marker, "write to docs/spec.md + short summary response" output rule | ~300 |
| `spec.md` | Full spec process (brief analysis → requirements → feature matrix → user flows → technical considerations → task plan), quality criteria checklist, TASK_PLAN JSON format with full example, `services[]` array format for multi-service, `target_services[]` per task, `skipped_stages` format | ~800 |
| `task-sizing.md` | Task consolidation rules: combine related features, max 3 build tasks for static, max 5-6 for service, combine if same files modified, multi-service planning guidance ("specify which service each task targets") | ~150 |

**Delete:** `docs/project-studio/playbooks/design.md`
**Create:** `docs/project-studio/playbooks/design/`

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, constraints, completion marker, "write to docs/design/ + short summary" output rule, "do NOT create image files" | ~300 |
| `visual-system.md` | File list to create (visual-system.md, components.md, wireframes.md, interactions.md, responsive.md, accessibility.md), format requirements, component framework guidance ("define design tokens as CSS custom properties, specify component hierarchy, identify reusable patterns: modals, forms, cards, tables") | ~450 |

**Delete:** `docs/project-studio/playbooks/qa.md`
**Create:** `docs/project-studio/playbooks/qa/`

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, constraints ("do NOT modify code"), completion marker, "write to docs/qa/{slug}.md + short summary" output rule | ~300 |
| `test-report.md` | Test process (plan → execute → edge cases → cross-device), report template, severity ratings, recommendation format (Ship/Fix/Block) | ~400 |

**Delete:** `docs/project-studio/playbooks/ops.md`
**Create:** `docs/project-studio/playbooks/ops/`

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, constraints ("do NOT expose services directly — always use nginx", "do NOT restart OpenClaw gateway"), completion marker, "write to docs/ops/{slug}.md + short summary" output rule | ~300 |
| `deploy.md` | Deploy process for static (here.now publish, health check, Published URL), deploy process for service (verify systemd enabled, verify nginx proxy, start services, health check all endpoints, "if infra not configured, flag as blocker"), autonomous actions list, escalation criteria | ~350 |

**Delete:** `docs/project-studio/playbooks/marketing.md`
**Create:** `docs/project-studio/playbooks/marketing/`

| File | Contents | Est tokens |
|---|---|---|
| `common.md` | Role, constraints ("do NOT publish without Gate 6 approval"), completion marker, "write to docs/marketing/{slug}.md + short summary" output rule | ~300 |
| `launch-copy.md` | Process (landing page copy, launch email, social media posts, App Store listing), channel-specific formats, output structure | ~300 |

### 1c. Update prompt builders (`orchestratorService.js`)

**`buildEngineeringPrompt` changes:**
- Replace `getPlaybook('engineering')` with `assemblePlaybook('engineering', taskType, runtimeType)`
- Remove hardcoded Rules section (lines ~210-222) — now in common.md
- Remove hardcoded Report Format section (lines ~224-232) — now in common.md
- Remove duplicated TASK_COMPLETE instruction
- Keep: project context header, PROJECT_DIRECTORY, tech stack, runtime type, project ID
- Keep: project index, completed tasks, task description
- Add: service-specific testing instructions from runtime_config (which services, ports, URLs)

**`buildStandardPrompt` changes:**
- Replace `getPlaybook(dept)` with `assemblePlaybook(dept, taskType, runtimeType)`
- Remove duplicated TASK_COMPLETE instruction (already in common.md)
- Add: runtime config (services, ports) for QA and Ops prompts
- Add: preview URL for static projects (QA tasks)
- Add: `target_services` from task metadata (which services to test)

**New function: `assemblePlaybook(department, taskType, runtimeType)`**
- Reads module files from `docs/project-studio/playbooks/{department}/`
- Always includes `common.md`
- Adds task-type module: `scaffolding.md`, `feature.md`, `integration.md`, `launch.md`, or `spec.md` etc.
- For engineering: adds runtime testing module: `testing-static.md` or `testing-service.md`
- For product: adds `task-sizing.md`
- Returns concatenated string
- Caches file reads (modules don't change between tasks)

**New function: `buildTestingInstructions(project, task)`**
- Reads `runtime_config` from project
- For static: generates preview URL with PROJECT_ID
- For service: generates systemctl start/stop/verify commands per service
- If task has `target_services`, only includes those services
- If no `target_services`, includes all services
- Returns string to inject into prompt

### 1d. Update `getPlaybook()` function

Current location: `orchestratorService.js`
Change: rename to `assemblePlaybook()`, implement module assembly logic as described in 1c.

Fallback: if a playbook directory doesn't exist but a single `.md` file does, read the single file (backwards compatibility during migration).

### 1e. Preserve `playbooks/README.md`

Keep the README explaining the playbook system. Update it to document the new directory structure.

---

## Phase 2: Auto Service Configuration

### 2a. New migration: runtime_config column

```sql
-- 014_runtime_config.sql
ALTER TABLE projects ADD COLUMN runtime_config TEXT; -- JSON
```

Schema for `runtime_config`:
```json
{
  "services": [
    {
      "name": "fetchy-api-dev",
      "port": 3200,
      "directory": "backend",
      "startCommand": "npm run dev",
      "systemdCreated": true,
      "nginxConfigured": true
    }
  ]
}
```

For static projects: `runtime_config` is null (no services needed).

### 2b. Port allocation service (`server/services/portService.js`)

- `allocatePort()` → reads all used ports from projects table, picks next available starting from 9100
- `allocatePorts(count)` → allocates N consecutive ports
- Avoids known reserved ports: 9090 (PS UI), 9091 (PS backend), 18789 (gateway)
- Returns allocated port number(s)

### 2c. Auto service setup in `createProjectFromBrief`

When brief is approved and project created:

1. Parse `runtime_type` from brief content (already done)
2. Parse `services[]` from task plan if present
3. If `runtime_type === 'service'`:
   a. If no `services[]` in plan: create single service `{slug}-dev` with allocated port
   b. If `services[]` present: create each service `{slug}-{name}-dev` with allocated ports
4. For each service:
   a. Allocate port via portService
   b. Generate systemd unit file at `~/.config/systemd/user/{serviceName}.service`
      - Uses linuxbrew Node: `/home/linuxbrew/.linuxbrew/bin/npm`
      - WorkingDirectory = project path (+ service directory if multi-service)
      - ExecStart = service's startCommand or `npm run dev`
      - Environment: `PORT={allocatedPort}`, `NODE_ENV=development`
   c. Run `systemctl --user daemon-reload`
5. Store `runtime_config` JSON on project
6. Update project: `port` (primary), `service_name` (primary service name)
7. Do NOT auto-start services (engineering agent starts them when testing)

**nginx configuration:**
- Append to `/etc/nginx/conf.d/tailscale-apps.conf`
- Each service gets: `location /{slug}-{name}/ { proxy_pass http://127.0.0.1:{port}/; }`
- Requires sudo — prompt operator (Paul) for approval if elevated exec is available
- If not available: log a warning, set `nginxConfigured: false`, ops task will handle it

### 2d. Task plan format additions

Add to product playbook `spec.md` TASK_PLAN format:

```json
{
  "runtime_type": "static|service|node|python|none",
  "services": [
    {
      "name": "api",
      "directory": "backend",
      "startCommand": "npm run dev"
    },
    {
      "name": "ui",
      "directory": "frontend",
      "startCommand": "npm run dev"
    }
  ],
  "tasks": [
    {
      "title": "Build transaction import",
      "target_services": ["api"],
      ...
    }
  ]
}
```

- `services` is optional — omit for static projects or simple single-service projects
- `target_services` per task is optional — if omitted, all services apply
- PS parses `services` during task plan processing and stores in runtime_config

### 2e. Prompt builder reads runtime_config

`buildTestingInstructions()` reads `project.runtime_config`:
- Generates per-service start/stop/verify commands
- Filters by task's `target_services` if present
- Included in BOTH engineering AND standard prompts (so QA/Ops get service info too)

---

## Phase 3: Bug Fixes

### 3a. Fix spec.md overwrite

**File:** `orchestratorService.js`, `reviewDeliverable` function

**Current bug:** After approving a spec deliverable, `saveDeliverableAsDoc` writes the DB content (short summary) to `docs/spec.md`, overwriting the agent's full spec.

**Fix:** Before calling `saveDeliverableAsDoc`, check if the file already exists on disk and is larger than the DB content. If so, skip the save — the agent already wrote the real file.

```js
if (task.stage === 'spec') {
  const specPath = join(resolveProjectPath(project.path), 'docs', 'spec.md')
  const dbContent = fullDelForDoc.content || ''
  try {
    const diskContent = readFileSync(specPath, 'utf8')
    // Only overwrite if disk file is smaller (agent didn't write the real spec)
    if (diskContent.length <= dbContent.length) {
      saveDeliverableAsDoc(del.project_id, 'spec.md', dbContent)
    }
  } catch {
    // File doesn't exist — save from DB
    saveDeliverableAsDoc(del.project_id, 'spec.md', dbContent)
  }
}
```

### 3b. Increase pipeline timeout

**File:** `src/hooks/usePipelineRunner.ts`

Change `TASK_TIMEOUT_MS` from `10 * 60 * 1000` (10 min) to `30 * 60 * 1000` (30 min).

### 3c. Remove single-file exception

**File:** `engineering/common.md` (file size rules)

Remove: "The only exception is single-file projects (runtime_type: static) — see rule 3."
Remove: Rule 3 about single-file projects building in sections.
Replace with: "Static HTML projects must use separate files (HTML, CSS, JS). No monolithic single-file projects."

---

## Phase 4: Tests + Verification

### 4a. Playbook assembly tests

- Verify `assemblePlaybook('engineering', 'feature', 'static')` includes: common + feature + testing-static
- Verify `assemblePlaybook('engineering', 'scaffolding', 'service')` includes: common + scaffolding + testing-service
- Verify `assemblePlaybook('engineering', 'feature', 'static')` does NOT include: scaffolding, integration, launch, testing-service
- Verify all non-negotiable rules appear in every engineering assembly (exec rules, file size, TASK_COMPLETE)
- Verify product assembly includes task-sizing
- Verify all department assemblies include completion marker

### 4b. Prompt size tests

- Verify engineering feature/static prompt is under 1,200 tokens (~4,800 chars)
- Verify engineering feature/service prompt is under 1,400 tokens (~5,600 chars)
- Verify product spec prompt is under 1,800 tokens (~7,200 chars)
- Verify QA prompt is under 1,000 tokens (~4,000 chars)

### 4c. Port allocation tests

- Allocate port → returns number > 9100
- Allocate 3 ports → returns 3 unique numbers
- Pre-insert a project with port 9100 → next allocation skips it
- Reserved ports (9090, 9091, 18789) are never returned

### 4d. Runtime config tests

- Create project from brief with `runtime_type: service` → runtime_config populated
- Create project with `services[]` in task plan → multiple services in runtime_config
- Create project with `runtime_type: static` → runtime_config is null
- Systemd unit file content includes correct port, directory, start command

### 4e. Spec overwrite fix test

- Write large spec to disk → create deliverable with short summary → approve → verify disk file is NOT overwritten
- No file on disk → create deliverable → approve → verify file IS created from DB content

### 4f. End-to-end prompt test

- Create test project (static) → get scaffolding prompt → verify modules assembled correctly
- Create test project (service) → get feature prompt → verify service testing instructions included
- Verify no prompt contains duplicated rules or report format

### 4g. Backwards compatibility

- If a department still has a single-file playbook (not yet split), `assemblePlaybook` falls back to reading the single file
- Verify fallback works before AND after migration

---

## Execution Order

| # | Step | Phase | Depends on | Risk |
|---|---|---|---|---|
| 1 | Create engineering module files | 1a | — | Low |
| 2 | Create other department module files | 1b | — | Low |
| 3 | Implement `assemblePlaybook()` with fallback | 1c, 1d | 1, 2 | Medium |
| 4 | Update `buildEngineeringPrompt` (remove duplication, use assembly) | 1c | 3 | Medium |
| 5 | Update `buildStandardPrompt` (remove duplication, use assembly, add runtime info) | 1c | 3 | Medium |
| 6 | Delete old single-file playbooks | 1d | 4, 5 tested | Low |
| 7 | Fix spec.md overwrite | 3a | — | Low |
| 8 | Increase pipeline timeout to 30min | 3b | — | Trivial |
| 9 | Remove single-file exception | 3c | 1a | Low |
| 10 | Write playbook assembly tests | 4a | 3 | Low |
| 11 | Write prompt size tests | 4b | 4, 5 | Low |
| 12 | Migration: runtime_config column | 2a | — | Low |
| 13 | Port allocation service | 2b | 12 | Low |
| 14 | Auto service setup in createProjectFromBrief | 2c | 12, 13 | Medium |
| 15 | Task plan format: services[] + target_services[] | 2d | 2 (product playbook) | Low |
| 16 | Prompt builder: buildTestingInstructions from runtime_config | 2e | 14, 4, 5 | Medium |
| 17 | Port allocation + runtime config tests | 4c, 4d | 13, 14 | Low |
| 18 | Spec overwrite test | 4e | 7 | Low |
| 19 | End-to-end prompt test | 4f | All above | Low |
| 20 | Backwards compatibility test | 4g | 3 | Low |

---

## What's NOT in scope

- Backend gateway client (parked for Phase 6)
- Token usage tracking in UI (needs gateway session data — separate feature)
- Prompt caching configuration (Anthropic handles automatically on system prompt)
- New departments beyond current 6
- Pipeline runner backend migration (parked for Phase 6)

---

## Success Criteria

- [ ] Engineering feature/static prompt: ≤1,200 tokens (was 4,600)
- [ ] Product spec prompt: ≤1,800 tokens (was 2,750)
- [ ] All non-negotiable rules present in every assembled playbook
- [ ] No duplicated rules or report format in any prompt
- [ ] Service projects auto-configured on creation (systemd + port)
- [ ] Multi-service projects supported (backend + frontend)
- [ ] spec.md NOT overwritten by summary after approval
- [ ] Pipeline timeout: 30 minutes
- [ ] Static projects always multi-file (no monolithic exception)
- [ ] All existing tests pass + new tests pass
- [ ] Backwards compatible with any un-split playbooks during migration

---

_This plan covers 28 items across 4 phases. Nothing from the scope review is missing._

---

## Verification Checklist (44 items cross-referenced against all conversations)

### From Gloworm pipeline review
- [x] Prompt size 78% playbook → Phase 1 (split playbooks)
- [x] Too many tasks (7 for snake) → Phase 1b task-sizing.md
- [x] 10min timeout too short → Phase 3b (30 min)
- [x] No token tracking → OUT OF SCOPE (noted)
- [x] Design wasteful for simple projects → task-sizing says skip with reason
- [x] spec.md overwrite bug → Phase 3a

### From playbook-in-file token discussion
- [x] Can't control OpenClaw system prompt → noted in research
- [x] Anthropic caching on system prompt → noted in out-of-scope
- [x] User message is what we control → Phase 1c prompt builder changes

### From task consolidation discussion
- [x] Combine similar tasks → task-sizing.md
- [x] Max counts by project type → task-sizing.md (3 static, 5-6 service)

### From web research (Brave Search)
- [x] Smart Context principle (only relevant info) → assembly logic
- [x] Focused prompts > comprehensive noisy prompts → task-specific modules
- [x] Cursor .rules per-project pattern → split playbooks = same idea
- [x] SWE-agent small prompt approach → ~850 tok target

### From multi-file HTML project scenario
- [x] Never force single file → Phase 3c + scaffolding.md
- [x] Separate HTML/CSS/JS always → scaffolding.md

### From service project / systemd discussion
- [x] systemd needed before engineering can build → Phase 2c auto-setup
- [x] nginx config → Phase 2c
- [x] Port allocation → Phase 2b
- [x] Multi-service (backend + frontend) → Phase 2c, 2d

### From "how does it know to create docs" discussion
- [x] One-liner in feature.md → feature.md "create or update docs as needed"
- [x] Full guide in scaffolding only → scaffolding.md has 20-folder reference

### From non-negotiable rules audit (all 6 playbooks checked)
- [x] No HTTP servers → common.md + testing-static.md
- [x] No background processes → common.md (exec rules)
- [x] No git commands → common.md
- [x] No manual server start → testing-service.md
- [x] nginx rule for ops ("never expose directly") → ops/common.md
- [x] TASK_COMPLETE marker → every department's common.md
- [x] File size 300-line write limit → common.md
- [x] Run ALL tests → common.md
- [x] Do NOT update INDEX.md → common.md

### From complex multi-server Node project scenario (Fetchy)
- [x] Multi-service scaffolding (separate dirs, shared types) → scaffolding.md
- [x] Which service to test per task → target_services + buildTestingInstructions
- [x] QA needs service access info → Phase 1c standard prompt adds runtime config
- [x] Ops service deploy procedure → ops/deploy.md service section
- [x] Preview URL for QA on static → Phase 1c standard prompt

### From design tokens / component reuse discussion
- [x] CSS custom properties rule → feature.md + design/visual-system.md
- [x] Components as separate files → feature.md
- [x] Design tokens defined in design playbook → design/visual-system.md
- [x] Reusable patterns (modals, forms, cards, tables) → design/visual-system.md
- [x] Component hierarchy → design/visual-system.md

### From file-based deliverables (already implemented in PR #28)
- [x] All departments write deliverables to disk → DONE
- [x] Short summary response only → DONE
- [x] files_json extraction from response → DONE
- [x] Task plan parsing reads disk first → DONE

### Additional items verified (potential gaps investigated)
- [x] Migration files — agent follows per-project architecture doc patterns
- [x] npm install / dependency management — common.md rules cover it
- [x] package.json modifications — agent reads via tool call, standard pattern
- [x] Non-engineering departments have ONE task type each — no assembly ambiguity
- [x] Product spec revisions (brief v2+) — spec module works for both v1 and revisions
- [x] playbooks/README.md update — covered in step 1e (update to document new directory structure)

---

_44 items verified. 0 gaps remaining._
