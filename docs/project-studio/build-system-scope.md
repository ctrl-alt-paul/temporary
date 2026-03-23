# Build System Scope — Engineering Tasks That Produce Real Code

_Scoped: 2026-03-23. For review: 2026-03-24._

## Problem

Engineering tasks currently produce markdown text stored in the DB. This is fine for spec/design (documents), but engineering needs to produce actual code files, folder structures, and working software.

## Current State

- Agent has full tool access (write, exec, read) via OpenClaw
- Deliverables are stored as text content in `task_deliverables.content`
- No project working directory convention
- No git integration for tasks
- Engineering playbook exists but doesn't instruct file creation

## What Needs to Change

### 1. Project Working Directory
Each project gets a folder: `workspace/projects/{project-slug}/`
- Created when project is created (brief approved)
- Subfolder structure depends on the project (agent decides based on tech stack)
- `.gitignore`, `README.md` scaffolded

### 2. Engineering Prompt Changes
The engineering task prompt needs to:
- Tell the agent the project directory path
- Instruct it to create actual files using `write` tool
- Tell it to run the code / verify it works if applicable
- Include the tech stack from the brief so it knows what to build with
- Tell it NOT to just produce markdown — produce working code

### 3. Deliverable = Summary + File Manifest
For engineering tasks, the deliverable should capture:
- **Summary**: what was built (the chat response text, as today)
- **Files created/modified**: list of paths (scanned from project dir or extracted from agent response)
- Not the file contents in the DB — those live on disk

### 4. Git Integration
Options (in order of complexity):

**A) Minimal: No git (simplest)**
- Agent writes files to project dir
- No branching, no commits
- CEO reviews deliverable summary + can browse files
- Good enough for v1

**B) Basic: Auto-commit per task**
- `git init` on project creation
- Agent writes files, system auto-commits after task completes
- Commit message = task title
- CEO can see git log
- No branching

**C) Full: Branch per task + PR**
- Branch created per task (`task/{task-id}`)
- Agent works on branch
- On task completion, create PR (or just show diff)
- CEO reviews diff, approves = merge to main
- Most professional but most complex

**Recommendation**: Start with **B** (auto-commit). It gives history and rollback without the complexity of branching. Can upgrade to C later.

### 5. Build Verification
After engineering writes code:
- If it's a static file (HTML/CSS/JS): can the agent open it and verify?
- If it's a Node app: can it `npm install && npm run dev`?
- If it has tests: `npm test`?
- The agent already has `exec` — it can do all this
- Add to engineering playbook: "Verify your code runs before completing"

### 6. Multi-Task Engineering
The snake game has 6 build tasks. They share a codebase:
- Core engine → controls → visuals → screen shake → power-ups → high score
- Each task builds on the previous one's files
- Agent needs to READ existing files before modifying
- Session context helps (same project session), but agent should also scan the project dir

### 7. What Changes Per Layer

| Layer | Change | Effort |
|---|---|---|
| **orchestratorService.js** | Add project dir to buildTaskPrompt, create dir on project creation | Small |
| **Engineering playbook** | Update to instruct file creation, verification | Small |
| **projectService.js** | Create project dir when project is created | Small |
| **Deliverable model** | Add `files` field (JSON array of paths) or scan after completion | Medium |
| **ProjectDetail UI** | Show file list in deliverable panel, maybe file viewer | Medium |
| **Git integration** | `git init`, auto-commit after task | Medium |
| **Build verification** | Add verification step to engineering prompt | Small |

### 8. Non-Goals (for now)
- CI/CD pipeline
- Deployment automation (that's the Ops department's job at launch stage)
- Code review by other agents (QA does testing, not code review)
- IDE integration
- Live preview in PS UI

## Estimated Effort
- **Minimal viable (options 1-3, no git)**: 2-3 hours
- **With git auto-commit**: +1-2 hours
- **With file viewer in UI**: +2-3 hours
- **Full scope**: ~6-8 hours

## Open Questions
1. Should the project dir be inside `workspace/projects/` or somewhere else?
2. Should we `git init` immediately or wait until first engineering task?
3. How do we handle projects with external repos (GitHub)?
4. Should the file manifest be auto-scanned or parsed from agent response?
5. Multi-file tasks: should the agent handle all 6 build tasks sequentially, or can they run in parallel?
