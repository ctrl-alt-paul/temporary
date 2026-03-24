# Build System Scope — Engineering Tasks That Produce Real Code

_v2 — Scoped: 2026-03-24. Replaces v1 from 2026-03-23._

---

## 1. Problem

Engineering tasks currently produce markdown text stored in the DB. Spec and Design produce documents — that's correct. Engineering must produce **actual code files, folder structures, and working software** on disk.

## 2. Current State

- Agent has full tool access (`write`, `exec`, `read`) via OpenClaw
- Deliverables stored as text in `task_deliverables.content`
- No project working directory convention
- No git integration for tasks
- Engineering playbook exists but doesn't instruct file creation
- DevOps page now shows all projects from DB (dynamic, not hardcoded)
- systemd services + nginx manage app runtime

## 3. Core Principles

1. **Code lives on disk, not in the database.** The DB tracks what was done. The files are the deliverable.
2. **The agent doesn't decide when it's done.** The system validates, then the CEO reviews.
3. **Every project follows the same structure.** Consistency across projects enables consistency across agents.
4. **Vertical slices, not horizontal layers.** Tasks produce end-to-end features, not isolated layers.
5. **The architecture doc is the shared brain.** It prevents drift, preserves decisions, and gives every task the full picture.

---

## 4. Project Directory

### 4.1 Location
Each project gets a folder: `workspace/projects/{project-slug}/`

### 4.2 Slug Generation
- Derived from project name at creation time (brief approval)
- Lowercase, hyphenated, no special characters, max 60 chars
- Unique constraint enforced in DB

### 4.3 Created When
Brief is approved → `createProjectFromBrief()` creates the DB row with slug.
Scaffolding task (Task 0) creates the physical directory and structure.

### 4.4 Mandatory Structure
Every project must have:
```
{project-slug}/
├── docs/
│   └── architecture/
│       └── CURRENT.md        ← living architecture doc
├── scripts/                  ← run scripts
├── tests/                    ← test code
├── README.md
└── .gitignore
```

### 4.5 Optional `docs/` Subfolders
Created where relevant to the project. The Spec agent determines which apply based on the brief:
- `docs/api`
- `docs/backend`
- `docs/engine`
- `docs/services`
- `docs/ui`
- `docs/shared`
- `docs/types`
- `docs/phase_docs`
- `docs/dev_only`

### 4.6 Documentation Maintenance Rule
Engineering tasks that change any of the following **must update the relevant doc before marking complete**:
- Architecture
- API behaviour
- Backend behaviour
- Engine or service logic
- User-facing behaviour
- Interfaces or contracts
- Data models or schemas
- Workflows
- Setup steps
- Scripts or tooling
- Folder structure
- Testing approach
- Phased rollout or handoff details

This is enforced by automated validation (Section 9).

---

## 5. Git Integration

### 5.1 Strategy: Option C — Commit on Completion, Tag on Approval

| Event | Git action |
|---|---|
| Project created (scaffolding task completes) | `git init`, initial commit |
| Task completes validation | Auto-commit |
| CEO approves task | `git tag approved/task-{id}` |
| CEO rejects (with revert) | `git revert` the task commit |
| CEO rejects (with notes) | No git action — code stays, task retries |

### 5.2 Commit Format
```
[task-{id}] {task title}

Department: Engineering
Project: {project name}
```

### 5.3 Local Only (v1)
No GitHub push for v1. Git provides history, rollback, and diff locally. GitHub integration is a future upgrade, likely tied to the Ops department's Launch stage workflow.

### 5.4 Agent Must Not Run Git Commands
The engineering prompt explicitly forbids git operations. Version control is managed by the system. Agent uses `write`, `read`, and `exec` for code — never `git`.

---

## 6. Task Design

### 6.1 Scaffolding Task (Task 0)
Every project starts with a scaffolding task before any feature work. It:
- Creates the project directory and mandatory structure
- Installs dependencies and configures the build toolchain
- Establishes coding patterns (documented in `CURRENT.md`)
- Sets up the test framework with a passing placeholder test
- Writes a minimal running entry point (proves the stack works)
- Commits a clean, working starting point

Scaffolding sets the foundation. Every subsequent task inherits its patterns. If scaffolding is wrong, everything is wrong.

### 6.2 Feature Tasks — Vertical Slices
Tasks must be **vertical slices** — each produces an end-to-end feature, not an isolated layer.

**Bad:** "Create all database tables" → "Create all API routes" → "Create all UI components"
**Good:** "Build the transaction import feature end-to-end" — schema, service, API, UI, tests.

Each task description must include:
- **What to build** — functional requirements
- **Integration points** — what existing code to connect with, what interfaces to use
- **Acceptance criteria** — concrete pass/fail checks
- **Edge cases to handle** — null states, errors, boundaries
- **Test requirements** — what to test, including regression on existing features

### 6.3 Integration Task (Final Build Task)
The last task in the build stage checks the seams:
- All features work together
- Navigation/flow is coherent
- Visual consistency across the app
- Shared state behaves correctly
- Edge cases at feature boundaries
- All tests pass, test count hasn't decreased
- App runs clean (no console errors, no warnings)

### 6.4 Task Dependencies
Tasks declare dependencies explicitly (which prior tasks must be complete). For v1 this is implicit via sequential ordering. The data model supports explicit DAG dependencies for future parallel execution.

### 6.5 Task Status Flow
```
queued → in_progress → validating → pending_review → approved
                ↑           │                           │
                │      fail (≤3)                    rejected
                └───────────┘                    (with notes)
                                                      │
                                                      ↓
                                                 in_progress
```

If validation fails 3 times → `blocked` (CEO intervention required).
If CEO rejects with revert → `queued` (git revert, clean slate).
If CEO rejects with notes → `in_progress` (agent gets feedback, retries with code intact).

---

## 7. Architecture Doc

### 7.1 Purpose
`docs/architecture/CURRENT.md` is the living map of the project. Every engineering agent reads it before starting and updates it after completing. It prevents drift, preserves decisions, and provides context continuity across tasks.

### 7.2 Template
```markdown
# Architecture — {project name}

## Overview
What this project is, one paragraph.

## Tech Stack
What's used and key reasons why.

## File Structure
Directory tree with annotations.

## Patterns
Naming conventions, error handling, component structure, state management.

## Data Flow
How data moves through the system.

## Key Decisions
Why things are the way they are (prevents future agents from overriding).

## Integration Points
Interfaces between modules, expected data shapes.

## Test Strategy
How tests are organised, what framework, how to run them.
```

### 7.3 First Feature Task Is Critical
Task 1 (after scaffolding) establishes real patterns. Its architecture doc updates become the template every subsequent task follows. It deserves extra review.

---

## 8. Engineering Prompt

### 8.1 Context Layers
The prompt includes context in priority order:
1. **Always included:** Architecture doc (`CURRENT.md`), task description, tech stack, project dir path
2. **Prior task summaries:** Completed tasks' summaries (compressed — title + what was built)
3. **Smart-loaded:** Files modified by dependency tasks (from git diff)
4. **On-demand:** Agent uses `read` tool to pull specific files during execution

### 8.2 Prompt Template
```
You are an engineering agent building {project_name}.
Tech stack: {tech_stack}

PROJECT DIRECTORY: {path}

ARCHITECTURE DOC:
{contents of CURRENT.md}

TASK: {title}
{description}

INTEGRATION POINTS: {what existing code to connect with}
ACCEPTANCE CRITERIA: {concrete pass/fail checks}
EDGE CASES TO HANDLE: {list}

PRIOR TASKS COMPLETED:
- {task 1 title}: {summary}
- {task 2 title}: {summary}

RULES:
1. Read existing files before modifying them.
2. Follow patterns established in the architecture doc.
3. Write actual code files using the write tool, not markdown.
4. Build in vertical slices — your feature should work end-to-end.
5. Write tests for your changes.
6. Run ALL tests (not just yours) — your code must not break existing features.
7. Verify the entire app runs and your feature works end-to-end.
8. Handle edge cases: null states, empty inputs, error paths, boundary conditions.
9. If you need to refactor earlier code, do it — update tests and architecture doc.
10. Update docs/architecture/CURRENT.md if you changed structure, patterns, or decisions.
11. Update relevant docs/ subfolders if you changed architecture, API, backend, engine,
    services, UI, interfaces, data models, workflows, setup, scripts, folder structure,
    testing, or phased rollout details.
12. Do NOT run any git commands. Version control is managed by the system.
13. Do NOT start long-running processes with raw exec. Follow systemd service rules.
14. If you cannot complete the task after 3 attempts, report what's failing and stop.

REPORT FORMAT (required):
When complete, provide your report in this structure:

## Summary
What was built in plain language.

## Files Created
- path/to/file.js — what it does

## Files Modified
- path/to/existing.js — what changed and why

## Tests Added
- tests/feature.test.js — what it covers

## Decisions Made
- Chose X over Y because Z

## Edge Cases Handled
- What happens when [scenario]

## Known Limitations
- Anything not covered or deferred

## Architecture Changes
- What was updated in CURRENT.md and why (or "No changes")
```

---

## 9. Validation System

### 9.1 Principle
The agent doesn't decide when it's done. After the agent signals completion, the system runs automated checks. If checks fail, the system sends the failures back to the agent for correction. This loop repeats up to 3 times before marking the task as blocked.

### 9.2 Validation Checks

| Check | What | How |
|---|---|---|
| Files changed | Were files created or modified? | Git diff against pre-task state |
| Tests written | Were test files created or modified? | Scan `tests/` dir for changes |
| Tests pass | Do all tests pass (not just new ones)? | Run test command, check exit code |
| App runs | Does the app start without crashing? | Run verify command with timeout |
| Architecture doc | Was CURRENT.md updated if structure changed? | Compare hash before/after; skip if no structural changes |
| Docs updated | Were relevant docs updated when code changed? | Map modified source files to expected doc folders |
| Test count | Were any tests deleted? | Compare test count before/after (feature + integration tasks only) |

### 9.3 Per-Task-Type Checks

| Check | Scaffolding | Feature | Integration |
|---|---|---|---|
| Files changed | ✓ | ✓ | Optional |
| Tests written | ✗ (placeholder only) | ✓ | ✗ |
| All tests pass | ✓ | ✓ | ✓ |
| App runs | ✓ | ✓ | ✓ |
| CURRENT.md updated | ✓ (created) | If structure changed | ✓ |
| Docs updated | ✗ | If relevant code changed | ✓ |
| Test count stable | ✗ | ✓ | ✓ |

### 9.4 Runtime-Specific Commands

Stored per project (DB field or project config, set during scaffolding):

| Runtime | Test command | Verify command |
|---|---|---|
| `node` | `npm test` | `timeout 10s npm run dev` (start, wait, check no crash, kill) |
| `static` | Lint/syntax check or skip | Check HTML file exists, no JS syntax errors |
| `python` | `pytest` | `timeout 10s python main.py` |
| `none` | Skip | Skip |

### 9.5 Validation Retry Loop

```
Agent signals "done"
    ↓
System runs validation checks
    ↓
All pass? → Git commit → pending_review (CEO sees it)
    ↓
Any fail? → Send failures back to agent in same session:
           "Validation failed:
            ✗ Tests: 2 failing (test_x, test_y)
            ✗ Architecture doc: not updated (3 new files added)
            ✓ App runs: OK
            Fix these issues and report again."
    ↓
Agent fixes → signals done again → re-validate
    ↓
3 failures? → Task moves to "blocked" with full details for CEO
```

### 9.6 Validation Service Errors
If the validation system itself fails (e.g., `npm test` hangs, git error), don't block the task. Move to `pending_review` with a warning flag: "Automated checks couldn't complete — manual review required."

### 9.7 `validationService.js`
New backend service. Core function:

```
validateTaskCompletion(projectId, taskId) → {
  passed: boolean,
  checks: [
    { name: 'files_changed', passed: boolean, detail: string },
    { name: 'tests_written', passed: boolean, detail: string },
    { name: 'tests_pass', passed: boolean, detail: string, output: string },
    { name: 'app_runs', passed: boolean, detail: string },
    { name: 'architecture_doc', passed: boolean, detail: string },
    { name: 'docs_updated', passed: boolean, detail: string },
    { name: 'test_count', passed: boolean, detail: string },
  ],
  error: string | null  // system error, not task failure
}
```

---

## 10. Execution Flow

### 10.1 Per-Task Flow
```
1.  Orchestrator creates new session for the task
2.  Orchestrator builds prompt (Section 8)
3.  Orchestrator sends prompt to gateway
4.  Agent works: reads files, writes code, runs commands, writes tests
5.  Agent signals completion with report
6.  Orchestrator runs validation (Section 9)
7.  If validation fails (≤3 retries):
      → Send failure details to agent in same session
      → Agent fixes → goto 5
8.  If validation fails 3 times:
      → Mark task as "blocked" with details
      → Notify CEO
9.  If validation passes:
      → Git commit with task metadata
      → Store deliverable (summary + file manifest from git diff)
      → Mark task as "pending_review"
10. CEO reviews:
      → Approve: git tag, task marked "approved", next task unlocked
      → Reject (with revert): git revert, task back to "queued" with notes
      → Reject (with notes): task back to "in_progress", agent gets feedback
```

### 10.2 Session Per Task
Each task gets its own gateway session. Reasons:
- Clean isolation — no context bleed from prior tasks
- Context window doesn't bloat across multiple tasks
- Architecture doc + prior task summaries provide continuity by design
- Bad session doesn't corrupt the project context

### 10.3 Concurrent Task Prevention
Only one task per project can be `in_progress` or `validating` at any time. The orchestrator checks before starting a task. This is enforced at the DB/service level.

### 10.4 CEO Triggers Each Task (v1)
Sequential execution. CEO approves Task N → manually kicks off Task N+1 (or system auto-queues the next task but waits for CEO to trigger execution). Auto-advance is a future optimisation.

---

## 11. Deliverable Model

### 11.1 Summary
Stored in `task_deliverables.content` — the agent's report text.

### 11.2 File Manifest
Stored in a new `files_json` field — JSON array of file paths with action (created/modified/deleted). Source of truth: `git diff` after commit, not agent self-report.

```json
[
  { "path": "src/engine.js", "action": "created" },
  { "path": "src/controls.js", "action": "modified" },
  { "path": "tests/engine.test.js", "action": "created" }
]
```

### 11.3 Validation Results
Stored in a new `validation_json` field — the full check results from `validationService`.

### 11.4 Cost Tracking
Captured from the gateway response per task:
- Input/output tokens
- Model used
- Session key
- Cost estimate (USD)
These fields already exist on `task_deliverables`.

---

## 12. DevOps Integration

### 12.1 Progressive Field Population

| Field | When set | By whom |
|---|---|---|
| `slug`, `description`, `tech_stack` | Brief approval | `createProjectFromBrief()` |
| `path` | Scaffolding task | System (orchestrator) |
| `runtime_type` | Spec stage | Spec agent determines type |
| `test_command`, `verify_command` | Scaffolding task | Engineering agent sets up, system stores |
| `service_name`, `port`, `ports` | Build stage (if app needs a service) | System, after CEO confirms |
| `auto_start` | Service setup | CEO toggle on DevOps page |

### 12.2 Static Project Previews
Static projects (HTML/CSS/JS) don't need a systemd service. Preview options:
- Agent can use `here.now` to publish a live URL
- "Open preview" in DevOps page → file:// link or temp local server
- Stored as a `preview_url` field on the project

### 12.3 App Project Service Setup
When a project with `runtime_type = node|python|etc` reaches Build stage and needs to run:
1. System asks CEO: "This project needs a running service. Set up now?"
2. If yes: create systemd service, add nginx config, update DevOps page
3. Auto-start toggle available on DevOps page

---

## 13. Spec → Engineering Handoff

The Spec agent must produce tasks in the format Engineering expects. The Spec playbook must be updated to require:

1. **Scaffolding task** always first
2. **Vertical slice feature tasks** with:
   - Functional requirements
   - Integration points
   - Acceptance criteria
   - Edge cases
   - Test requirements
3. **Integration task** always last
4. **Dependency ordering** — which tasks depend on which
5. **Runtime type declaration** — static, node, python, etc.
6. **Test and verify commands** — what to run

---

## 14. Implementation Plan

### Phase A: Core Build System (MVP)
| Layer | Change | Effort |
|---|---|---|
| `validationService.js` | New service: all validation checks | Medium |
| `orchestratorService.js` | Task prompt (Section 8), validation loop, session management | Medium |
| `projectService.js` | Create project dir on scaffolding, git init, commit/tag/revert | Small |
| Engineering playbook | Full rewrite per Section 8 | Small |
| Spec playbook | Update for task format (Section 13) | Small |
| Task status flow | Add `validating` status, retry counter | Small |
| DB migration | Add `files_json`, `validation_json` to deliverables; `test_command`, `verify_command` to projects | Small |
| Concurrent task guard | Check before starting any task | Small |

### Phase B: CEO Review UI
| Layer | Change | Effort |
|---|---|---|
| ProjectDetail UI | Show validation results, file manifest, git diff | Medium |
| Approval flow | Reject options (revert vs notes) | Medium |
| DevOps page | Preview links for static projects | Small |

### Phase C: Future (not v1)
- Explicit task dependency DAG
- Parallel task execution
- GitHub push integration (Ops/Launch stage)
- Auto-advance through task queue
- Code quality/style enforcement
- Coverage tracking

---

## 15. Non-Goals (v1)

- CI/CD pipeline
- Deployment automation (Ops department handles this at Launch)
- Code review by other agents (QA does testing, not code review)
- IDE integration
- Live preview embedded in PS UI
- Branch-per-task git workflow (upgrade path from Option C)
- Multi-agent parallel execution on same project

---

## 16. Open Questions (Resolved)

| Question | Decision |
|---|---|
| Project dir location? | `workspace/projects/{slug}/` |
| Git init timing? | On scaffolding task completion (Task 0) |
| External repos? | Local only for v1; GitHub at Launch stage |
| File manifest source? | Git diff (source of truth) + agent report (human-readable) |
| Parallel tasks? | Sequential for v1, DAG data model supports future parallel |
| When to commit? | On validation pass (before CEO review) |
| When to tag? | On CEO approval |
| Session model? | One session per task |
| Auto-advance? | CEO triggers each task for v1 |

---

_Last updated: 2026-03-24_
