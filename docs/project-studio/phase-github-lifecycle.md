# Phase: GitHub Integration & Project Lifecycle

_Depends on: CLI Engines phase (for import scanning via Claude Code)._
_Related: CEO Direct Control phase (Project Chat uses import assessment from this phase)._

---

## 1. What This Phase Delivers

1. **Push to GitHub** — create repos, push on gate approval, branch-per-stage strategy
2. **Import from GitHub** — clone, scan, assess, create project in PS
3. **Import from local path** — same flow for projects already on disk
4. **Manual work detection** — auto-detect non-PS commits, generate retrospective tasks
5. **`.ps-manual-work.md` ingestion** — Cursor/editor writes summary, PS creates tasks from it
6. **Branch strategy** — PS works on branches, merges to main on approval, clean send-back
7. **"I'll Do This" task mode** — CEO claims a task, PS validates on completion

**Prerequisites:**
- [x] `gh` CLI installed and authenticated (`ctrl-alt-paul`, keyring auth)
- [x] CLI Engines phase complete (for Claude Code codebase scanning on import)

---

## 2. Branch Strategy

### Current state
PS commits directly to `main`/`master`. Send-back uses `git reset --hard` which rewrites history. No GitHub push — all local.

### New strategy

**PS never commits to main directly.** All pipeline work happens on branches.

```
main (stable, deployable)
  └── ps/build-20260328-143022  ← pipeline creates branch per stage run
        ├── [task-xxx] scaffolding
        ├── [task-yyy] auth endpoint
        └── [task-zzz] dashboard UI
```

**Branch lifecycle:**
1. Pipeline starts → creates branch `ps/{stage}-{YYYYMMDD-HHmmss}` from current main
2. All task commits go on this branch
3. Gate approved (stage complete) → squash-merge into main, delete branch
4. Send-back → delete branch, main is untouched
5. If GitHub connected → push main after merge

**Merge approach:** Squash merge per stage. One clean commit on main per stage: `[stage] Build complete — 5 tasks`. Full history preserved in the branch (viewable on GitHub before merge).

**Squash merge author:** `Project Studio <ps@local>`. Manual commits by the CEO retain their own authorship.

**Why this is safer:**
- Main is always stable — never has half-finished work
- Send-back is just `git branch -D` — no history rewriting
- GitHub push is safe — main only moves forward
- You can review the branch on GitHub before approving the gate

### Backward compatibility — existing projects

Branch strategy applies to **new stage runs only**. Existing projects that already have commits on main keep those commits. The next time a stage runs on an existing project, it creates a branch from the current main. No migration, no retroactive changes.

### Why not an intermediate branch?

PS's unit of approval is the **stage**. Gates sit between stages. When a gate is approved, that stage's work is done and should land on main. There is no workflow that accumulates multiple stages before merging — each stage is independently approved. An intermediate branch would always be either identical to main (just merged) or ahead of main (waiting for nothing). One branch per stage, merging to main on approval, is the simplest model that matches how PS actually works.

### Use cases

**Normal pipeline — Build stage, 5 tasks:**
1. Pipeline starts → `git checkout -b ps/build-20260330-100000` from main
2. Tasks 1-5 each commit on the branch
3. CEO reviews, approves gate → squash merge to main as `[Build] Complete — 5 tasks`
4. Branch deleted. Main has one clean commit.

**Send-back after task 3 fails:**
1. Branch has commits from tasks 1-3
2. CEO sends back → `git checkout main && git branch -D ps/build-...`
3. Main is untouched. Clean slate.
4. Pipeline restarts → new branch from main, tasks re-run

**"I'll Do This" in a build stage:**
1. PS branch exists: `ps/build-20260330-100000`
2. Paul claims task 3 → PS tells him: *"Working on branch ps/build-20260330-100000. Make your changes there and click Mark Complete."*
3. Paul's commits land on the PS branch alongside engine commits
4. He clicks Mark Complete → validation runs on the branch
5. Rest of stage continues on same branch

**Manual work between stages (outside PS):**
1. Build stage done, merged to main
2. Paul does ad-hoc work in Cursor → commits land on main directly
3. Paul clicks "Sync Manual Work" or starts next stage
4. PS detects non-PS commits on main → creates retrospective tasks
5. Test stage starts → new branch from main (includes Paul's work)

**GitHub push:**
1. Gate approved → squash merge to main → `git push origin main`
2. Only main is pushed. Stage branches are local working state.
3. GitHub always shows clean, linear history.

### Git operations by event

| Event | Git action |
|---|---|
| Pipeline starts (stage) | `git checkout -b ps/{stage}-{timestamp}` from main |
| Task completes | `git commit` on current branch (existing behaviour) |
| Gate approved | `git checkout main && git merge --squash ps/{branch} && git commit` (author: `Project Studio <ps@local>`) |
| Gate approved + GitHub | `git push origin main` (uses `default_branch` field) |
| Send-back | `git checkout main && git branch -D ps/{branch}` |
| Task reset | `git revert` on branch (existing behaviour) |
| Manual work detected | Commits already on main — PS creates retrospective tasks |

---

## 3. GitHub Push

### Setup (per project)

Project Settings gets a "GitHub" section:
- **"Connect to GitHub"** button
- Creates private repo on `ctrl-alt-paul` account via `gh repo create`
- Or links existing repo via URL
- Stores `github_repo` on project (field already exists in schema)

### When PS pushes

| Trigger | What's pushed |
|---|---|
| Gate approved (stage merge) | main branch |
| Manual "Push to GitHub" button | Current state of main |
| Launch stage complete | Final push + tag `v1.0` |

PS does NOT push branches — only main after merge. Branches are local working state.

### Push failure & retry

If a push fails (auth, network, etc.), PS sets `github_push_pending = 1` on the project. Pipeline does NOT pause — the failure is logged as a warning. On the next gate approval, PS checks `github_push_pending` and retries the push before pushing the new merge. The flag is cleared on success.

UI shows a warning badge on the GitHub section in settings when `github_push_pending = 1`: "⚠️ Push pending — last push failed. [Retry Now]"

### DB changes

`projects.github_repo` already exists. New fields:
- `projects.github_push_enabled` (INTEGER, default 0)
- `projects.github_push_pending` (INTEGER, default 0)

### Implementation

```javascript
async function pushToGithub(projectId) {
  const project = getProject(projectId)
  if (!project.github_repo || !project.github_push_enabled) return
  const cwd = resolveProjectPath(project.path)
  const branch = project.default_branch || 'main'
  try {
    await execAsync(`git push origin ${branch}`, { cwd, timeout: 30000 })
    db.prepare("UPDATE projects SET github_push_pending = 0 WHERE id = ?").run(projectId)
  } catch (err) {
    db.prepare("UPDATE projects SET github_push_pending = 1 WHERE id = ?").run(projectId)
    console.warn(`GitHub push failed for ${project.name}: ${err.message}`)
    // Non-fatal — pipeline continues
  }
}

async function createGithubRepo(projectId) {
  const project = getProject(projectId)
  const slug = project.slug
  await execAsync(`gh repo create ctrl-alt-paul/${slug} --private --source=. --push`, {
    cwd: resolveProjectPath(project.path), timeout: 30000
  })
  db.prepare("UPDATE projects SET github_repo = ?, github_push_enabled = 1 WHERE id = ?")
    .run(`ctrl-alt-paul/${slug}`, projectId)
}
```

---

## 4. Import from GitHub

### UI

Projects page → **"Import Project"** button (top right, next to "New Project").

**Import modal:**
1. **Source selector:** GitHub URL | Local Path
2. **GitHub URL input:** `https://github.com/ctrl-alt-paul/plynk-io` or `ctrl-alt-paul/plynk-io`
3. **Local path input:** `/home/paul/Projects/my-app` (with directory picker if possible)
4. **"Scan"** button → clones/reads, shows confirmation dialog with estimated cost
5. **Cost confirmation:** "Scanning uses Claude Code CLI (~$0.05–0.20 depending on project size). Proceed?"
6. **Assessment display:** tech stack, file count, test coverage, issues found, suggested actions
7. **Stage selector:** dropdown to choose starting stage (default: Maintain)
8. **"Import"** button → creates project in PS

### Import flow (backend)

```
1. Clone repo (GitHub) or validate path (local)
   → gh repo clone {url} {workspace/projects/{slug}}
   → or symlink/copy from local path

2. Cost confirmation (frontend)
   → Show dialog: "Scanning uses Claude Code (~$0.05–0.20). Proceed?"
   → User confirms → proceed to scan

3. Scan codebase via Claude Code CLI:
   claude -p "Analyze this codebase. Report: tech stack, runtime type,
   file structure overview, test coverage, code quality issues,
   package dependencies, database setup if any.
   Return as JSON." \
   --allowedTools "Read,Bash(find *),Bash(cat *),Bash(wc *)" \
   --output-format json --json-schema '{...}'

4. Parse scan results → create project in DB:
   - name, slug, path, runtime_type (from scan)
   - tech_stack (from scan)
   - stage = user-selected stage (default 'maintain')
   - build_engine = 'claude-code' (default for imported)
   - Stages before selected stage: marked as virtually complete (gate records, no tasks)

5. Auto-generate docs:
   - docs/INDEX.md (file manifest)
   - docs/architecture/CURRENT.md (from scan)
   - CLAUDE.md (for Claude Code CLI)

6. Git setup:
   - Ensure git repo exists (init if not)
   - Set remote to GitHub URL
   - Detect default branch (see section 9)

7. Open Project Chat (CEO Direct Control phase) or Import Assessment modal
   → "Here's what I found. What would you like to do?"
```

### Scan assessment structure

```json
{
  "tech_stack": ["Node.js", "Express", "React", "SQLite"],
  "runtime_type": "service",
  "file_count": 847,
  "test_coverage": "none",
  "entry_points": ["backend/index.js", "frontend/src/main.tsx"],
  "dependencies": { "production": 42, "dev": 18 },
  "issues": [
    { "severity": "high", "issue": "No tests directory found" },
    { "severity": "medium", "issue": "Mixed CommonJS and ESM imports" },
    { "severity": "low", "issue": "No .gitignore — node_modules tracked" }
  ],
  "suggested_actions": [
    "Add test framework and basic test suite",
    "Standardize on ESM imports",
    "Add .gitignore and clean tracked node_modules"
  ]
}
```

### Import stage selection

Default to `maintain`, with a dropdown to override:

```
Project stage: [Maintain ▾]
  • Build     — "I want PS to continue building this"
  • Test      — "Built but needs testing"
  • Launch    — "Tested, ready to ship"
  • Maintain  — "In production, needs features/fixes" ← default
```

Most imports are existing projects needing ongoing work, so `maintain` is the right default. For half-built projects, CEO selects the appropriate stage. Stages before the selected one are marked as virtually complete — gate records created with no tasks, so the project history shows a clean progression.

### Large project handling (1000+ files)

Claude Code has native file awareness — it can index large codebases. But for the assessment scan:
- Use `find . -type f | head -2000` to get file list (cap at 2000)
- Read `package.json`, key config files, entry points only (not every file)
- Use `--mode plan` for read-only analysis (no accidental changes)
- Assessment is a summary, not a full code review — deeper analysis happens in tasks

---

## 5. Import from Local Path

Same flow as GitHub import but skips the clone step:

1. Validate path exists and is a directory
2. Check if it's already a git repo (init if not)
3. Cost confirmation dialog (same as GitHub import)
4. Same Claude Code scan
5. Create project in PS pointing at existing path
6. **Do NOT copy/move files** — PS manages in-place

### Edge case: path is inside `workspace/projects/` already
Just create the DB record pointing to it. No file operations.

### Edge case: path is outside workspace
Create a symlink in `workspace/projects/{slug}` → original path. PS works via the symlink. Original stays untouched.

---

## 6. Manual Work Detection

### Auto-detect (on pipeline resume or "Sync" button)

When PS prepares to run pipeline or user clicks "Sync Manual Work":

```javascript
async function detectManualWork(projectId) {
  const project = getProject(projectId)
  const cwd = resolveProjectPath(project.path)

  // Find commits not made by PS (no [task-], [gate], [system] prefix)
  const { stdout } = await execAsync(
    'git log --oneline --no-merges --format="%H|%s|%an|%ai" ' +
    'HEAD...$(git describe --tags --abbrev=0 2>/dev/null || git rev-list --max-parents=0 HEAD)',
    { cwd }
  )

  const psPatterns = /^\[(task|gate|system|manual)\]/
  const manualCommits = stdout.trim().split('\n')
    .filter(Boolean)
    .map(line => {
      const [hash, subject, author, date] = line.split('|')
      return { hash, subject, author, date }
    })
    .filter(c => !psPatterns.test(c.subject))

  if (manualCommits.length === 0) return []

  // Send to OC agent for task generation
  const diffs = await execAsync(
    `git diff ${manualCommits[manualCommits.length-1].hash}~1..${manualCommits[0].hash} --stat`,
    { cwd }
  )

  // Agent analyses and returns structured tasks
  // (Implementation in CEO Direct Control phase — uses OC agent)
  return manualCommits
}
```

### `.ps-manual-work.md` ingestion

PS checks for this file as a **pre-flight step before creating the next stage branch**:

1. CEO starts pipeline or clicks "Sync Manual Work"
2. PS reads `.ps-manual-work.md` on main
3. Creates retrospective tasks (`status: done`, `engine: manual`)
4. Deletes file, commits deletion on main: `[system] Ingested manual work log`
5. NOW creates the stage branch from clean main

This ensures the deletion commit lands on main before any branch exists — no branch/main divergence.

**File format:**

```markdown
# Manual Work Summary
## Tasks
- title: Added CDR webhook endpoint
  files: backend/webhooks.js, backend/routes.js
  description: Implemented CDR data notification webhook with signature verification
- title: Fixed auth token expiry
  files: backend/auth.js
  description: Token refresh was failing silently, added retry logic
```

**Validation:** PS checks each listed file actually exists in git history. Prevents stale/fabricated entries.

**Malformed file handling:** Parse what's valid, warn about unparseable entries in the pipeline log. Don't block the pipeline — partial ingestion is better than no ingestion.

---

## 7. "I'll Do This" Task Mode

### UI

Queued task card shows an additional button:

```
[Run]  [I'll Do This]  [Edit]  [Delete]
```

### Flow

1. CEO clicks "I'll Do This" → task status = `manual_in_progress`, `engine_override = 'manual'`
2. Task card shows: `👤 Manual — Mark complete when done`
3. CEO works in Cursor/editor, makes changes on the PS stage branch
4. CEO clicks **"Mark Complete"** on the task card
5. PS runs validation (tests pass, files changed, etc.)
6. If valid → status `done`, engine `manual`
7. If invalid → shows failures, CEO fixes and retries

### Pipeline interaction — manual tasks block subsequent tasks

Manual tasks block all subsequent tasks in the same stage. PS does not have explicit dependency graphs between tasks — tasks within a stage run sequentially by order. The simpler rule is: if you claim a task, everything after it waits.

If you want tasks after a manual task to proceed first, reorder the manual task to last in the stage before claiming it (drag to reorder).

- Pipeline log shows: "⏸ Waiting for manual task: {title}"
- Pipeline does not proceed to the next stage until all tasks (including manual) are complete

### DB

Add `manual_in_progress` to valid task statuses. `engine_override = 'manual'` set when claimed.

---

## 8. Duplicate / Conflict Detection

### Import duplicate detection

Before importing, check:
- `projects.path` — is another project already pointing at this directory?
- `projects.github_repo` — is this repo URL already imported?
- If duplicate found → warn: "This project is already managed by PS as '{name}'"

### Git conflict detection

Before pipeline starts:
```javascript
const { stdout } = await execAsync('git status --porcelain', { cwd })
if (stdout.trim()) {
  // Uncommitted changes exist — likely manual work
  return { warning: 'uncommitted_changes', files: stdout.trim().split('\n').length }
}
```

UI shows: "⚠️ {N} uncommitted changes detected. [Sync Manual Work] or [Stash & Continue]"

### Branch conflict

Before creating a pipeline branch, check if one already exists:
```javascript
const exists = await execAsync(`git rev-parse --verify ps/${stage}`, { cwd }).catch(() => null)
if (exists) {
  // Stale branch from previous failed run — delete it
  await execAsync(`git branch -D ps/${stage}-*`, { cwd })
}
```

---

## 9. Default Branch Detection

On import, detect the repo's default branch:
```javascript
const { stdout } = await execAsync('git symbolic-ref refs/remotes/origin/HEAD', { cwd })
// Returns: refs/remotes/origin/main or refs/remotes/origin/develop
const defaultBranch = stdout.trim().split('/').pop()
```

Store in `projects.default_branch` (new field, default `'main'`). All PS branch operations use this instead of hardcoded `main`.

---

## 10. UI Changes

### Projects Page

**"Import Project"** button — top right, next to existing "New Project":
```
[+ New Project]  [📥 Import Project]
```

### Import Modal

```
┌─────────────────────────────────────────────────┐
│ 📥 Import Project                          [X]  │
│                                                  │
│ Source:  ○ GitHub  ○ Local Path                   │
│                                                  │
│ GitHub URL: [ctrl-alt-paul/plynk-io        ]     │
│                                                  │
│ [Scan Project]                                   │
│                                                  │
│ ─── Cost Confirmation ───────────────────────    │
│ ⚠️ Scanning uses Claude Code (~$0.05–0.20).      │
│ [Cancel]  [Proceed with Scan]                    │
│                                                  │
│ ─── Assessment ──────────────────────────────    │
│ Tech: Node.js, Express, React, SQLite            │
│ Files: 847 | Tests: None | Runtime: service      │
│                                                  │
│ Issues Found:                                    │
│ 🔴 No test framework                             │
│ 🟡 Mixed import styles (CJS + ESM)               │
│ 🟢 Has .gitignore                                │
│                                                  │
│ Suggested: Clean up → Add tests → Then features  │
│                                                  │
│ Starting stage: [Maintain ▾]                     │
│   • Build — "I want PS to continue building"     │
│   • Test — "Built but needs testing"             │
│   • Launch — "Tested, ready to ship"             │
│   • Maintain — "In production" ← default         │
│                                                  │
│ [Import & Open Project Chat]                     │
└─────────────────────────────────────────────────┘
```

After import → opens Project Detail with Project Chat panel (CEO Direct Control phase) pre-loaded with the assessment.

### Project Settings — GitHub Section

```
─── GitHub ─────────────────────────
Repository: ctrl-alt-paul/bankaroo  [Disconnect]
Auto-push on gate: ✅ Enabled       [Toggle]
[Push Now]  [View on GitHub ↗]

⚠️ Push pending — last push failed. [Retry Now]   ← only shown when github_push_pending = 1
```

### Task Card — Manual Mode

```
┌─────────────────────────────────────────────────┐
│ 📋 CDR webhook endpoint        👤 Manual         │
│ Engineering · Build · High                       │
│ Waiting for you to complete...                   │
│ [Mark Complete]  [Cancel Manual]                 │
└─────────────────────────────────────────────────┘
```

### Pipeline Log — Branch Events

```
10:14:00  🌿 Created branch ps/build-20260328-141400
10:14:02  ▶ Running: Project scaffolding
...
10:25:00  ✓ Stage complete — merging to main
10:25:01  📤 Pushed to GitHub (ctrl-alt-paul/bankaroo)
```

---

## 11. Backend Changes

### New Files

| File | Purpose | Est. Lines |
|---|---|---|
| `server/services/githubService.js` | Create repo, push, clone, branch ops, push retry | ~180 |
| `server/services/importService.js` | Scan, assess, create project from import, stage selection | ~220 |
| `server/services/manualWorkService.js` | Detect commits, parse `.ps-manual-work.md`, create tasks | ~120 |
| `server/db/migrations/027_github_lifecycle.sql` | New fields | ~10 |
| `tests/github-lifecycle.test.ts` | Tests | ~150 |

### Modified Files

| File | Changes |
|---|---|
| `server/services/projectService.js` | Branch create/merge/delete ops, update gitCommitGate for branch strategy, squash merge with `Project Studio <ps@local>` author |
| `server/services/gateService.js` | Call branch merge + GitHub push on gate approve, check `github_push_pending` for retry |
| `server/services/taskRunnerService.js` | Branch creation on pipeline start, handle `manual_in_progress` status, `.ps-manual-work.md` pre-flight ingestion |
| `server/index.js` | Import endpoints, GitHub endpoints, manual work endpoints |
| `src/pages/Projects.tsx` | Import button + modal |
| `src/pages/ProjectDetail.tsx` | Manual task UI, GitHub section in settings |

### DB Migration 027

```sql
ALTER TABLE projects ADD COLUMN github_push_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN github_push_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN default_branch TEXT NOT NULL DEFAULT 'main';
```

`github_repo` already exists. `engine_override` and `build_engine` from CLI Engines phase.

---

## 12. Edge Cases

| Edge Case | Handling |
|---|---|
| GitHub repo already exists | Link to it instead of creating. `gh repo clone` if not local. |
| Clone fails (private, no access) | Clear error: "Cannot access repo — check permissions" |
| Local path doesn't exist | Validate before scan. Clear error. |
| Import a monorepo (multiple apps) | Import points at the specific subdirectory, not repo root |
| Project has submodules | Warn: "Submodules detected — PS manages the main repo only" |
| Large repo (1000+ files) | Assessment uses file list + key files only. Full reading deferred to task execution. |
| Import project PS already manages | Duplicate detection — warn, don't create duplicate |
| Push to GitHub fails (auth, network) | Non-fatal — set `github_push_pending = 1`, retry on next gate. Pipeline doesn't pause. |
| Manual work `.ps-manual-work.md` is malformed | Parse what's valid, warn about unparseable entries in pipeline log. Don't block pipeline. |
| "I'll Do This" on a task mid-pipeline | Manual task blocks all subsequent tasks in same stage. Pipeline waits. |
| Send-back with GitHub already pushed | Branch is deleted locally. Main on GitHub is untouched (was never updated from this branch). |
| Merge conflict on squash-merge to main | Extremely unlikely (only PS commits to branch). If happens, pause pipeline with error. |
| `develop` as default branch | Detected on import, stored in `default_branch`, used everywhere instead of hardcoded `main` |
| No git in project directory | `git init` on import |
| Existing project (pre-branch strategy) | Branch strategy applies to new stage runs only. No migration. Next stage run creates a branch from current main. |
| `.ps-manual-work.md` present when stage starts | Ingested as pre-flight step on main before branch creation. File deleted, deletion committed on main. |
| Import with non-default starting stage | Stages before selected stage get virtual gate records (no tasks). Project history shows clean progression. |
| Scan cost on import | Confirmation dialog shown before Claude Code scan executes. User must approve. |

---

## 13. Rollout Plan

1. Branch strategy — update `projectService.js` git ops
2. GitHub push — create/link repo, push on gate, push retry mechanism
3. Import modal — UI + clone + scan via Claude Code + cost confirmation + stage selector
4. Manual work detection — auto-detect + `.ps-manual-work.md` pre-flight ingestion
5. "I'll Do This" — task claiming + sequential blocking + validation on complete
6. Test on existing project (connect Gloworm to GitHub)
7. Test import (import an existing project from `ctrl-alt-paul`)

---

_Last updated: 2026-03-30_
