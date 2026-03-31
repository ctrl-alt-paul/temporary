# Phase B: Briefs, Analysis & Intelligence

_Make the chat smart — brief versioning, code analysis, quality enforcement, model selection._

_Depends on: Phase A (chat + canvas working end-to-end)._

---

## What This Phase Delivers

1. **Brief versioning** — full briefs (v1.0, v1.1, v1.2) stored per project, viewable on the Brief stage
2. **Code analysis** — on-demand Claude Code `--mode plan` for reading project source files
3. **AGENTS.md Project Chat Mode** — behavioural rules for Dex in project chat context
4. **Model selection** — choose which model powers the chat, configured in project settings
5. **Task description quality enforcement** — system prompt enforces implementation-ready descriptions
6. **Brief stage viewer** — tabbed brief history on the Brief stage, latest first

---

## 1. Brief Versioning

### Schema Change

Add `project_id` to `briefs` table so briefs can exist without an idea origin:

```sql
-- Migration 030 (or appended to 029 if Phase A hasn't shipped yet)
ALTER TABLE briefs ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;
```

This allows:
- Ideas Lab briefs: `idea_id` set, `project_id` null (existing behaviour)
- Project Chat briefs: `project_id` set, `idea_id` may be null (imported projects)
- Both set: project originated from Ideas Lab, subsequent versions created via Project Chat

### How It Works

1. CEO discusses scope changes in Project Chat
2. Dex extracts items to the `brief_changes` canvas section
3. CEO reviews and applies
4. On Apply, `projectChatService.js` generates a new brief version:
   - Query max version for this project's briefs → increment
   - Build `content_json` as a complete brief (not a fragment)
   - Include a `changes_from_previous` summary noting what changed
   - Store as a new row in `briefs` with `status: 'approved'` (CEO approved via Apply)
5. React Query invalidates project detail → new brief version visible

### Brief Content Structure

Each brief version is a complete document:

```json
{
  "name": "Project Name",
  "description": "Full project description...",
  "problem": "...",
  "users": "...",
  "features": ["feature 1", "feature 2"],
  "tech": "...",
  "constraints": "...",
  "changes_from_previous": "v1.1: Added dark mode theming. Removed analytics dashboard (descoped)."
}
```

The `changes_from_previous` field is what makes versions useful — CEO can see exactly what changed without diffing.

### Projects Without a Brief (v1.0 from code analysis)

When Project Chat opens on a project with no brief:
- System prompt tells Dex: "This project has no brief."
- Dex can offer: "Want me to analyse the codebase and draft a v1.0?"
- If yes → triggers code analysis (see Section 2), Dex drafts brief from findings, extracts to `brief_changes` canvas section
- CEO reviews on canvas, applies → v1.0 created
- Subsequent changes become v1.1, v1.2

### Brief Stage Viewer

On the Project Detail page, the Brief stage shows:
- Tabbed view of all brief versions (v1.0, v1.1, v1.2)
- Latest version shown by default
- Each tab shows the full brief content + `changes_from_previous` summary
- Brief content rendered as readable cards (same style as Ideas Lab brief viewer)

Implementation: update the Brief stage section in `ProjectDetail.tsx` to query all briefs for the project and render tabs.

---

## 2. Code Analysis

On-demand codebase analysis via Claude Code `--mode plan` (read-only). Never runs automatically except on import assessment (Phase C).

### Triggers

**In-chat request:**
```
CEO: "Is the auth module handling errors properly?"
Dex: "I'll need to scan the codebase. Scope: server/routes/auth*, server/services/auth*
      Estimate: ~20-40s, ~$0.03-0.08
      [Analyse] [Skip — answer from what I know]"
```

Two options rendered as inline buttons in the chat message. Analyse triggers the scan. Skip means Dex answers from DB context only.

**Explicit request:**
```
CEO: "Analyse the codebase"
Dex: "What should I focus on? [Full overview] [Specific area...]"
```

### Implementation

Analysis runs through `cliEngineService.js` (already manages Claude Code as a child process):
- `--mode plan` flag (read-only)
- `--allowedTools "Read,Bash(find *),Bash(cat *),Bash(grep *)"` (read-only tools)
- `--output-format json`

**Flow:**
1. CEO confirms analysis in chat
2. Browser sends message "Analyse: {query}" (or Dex's own analysis request text)
3. Server endpoint `POST /api/project-chat/:projectId/analyse` runs Claude Code
4. Server returns analysis results
5. Browser injects results as context into the next message to Dex
6. Dex interprets findings, responds with summary + extraction tags for proposed tasks/changes

### Analysis Cache

```sql
-- Add to migration 029 or 030
CREATE TABLE IF NOT EXISTS project_analysis_cache (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  scope TEXT,
  result TEXT NOT NULL,
  commit_hash TEXT,
  cost_usd REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_analysis_cache_project ON project_analysis_cache(project_id);
```

- Same scope within 1 hour: serve from cache
- Invalidate when `commit_hash` changes (new commits since last scan)
- `project.path` must be set — analysis button disabled when null

### Cost Controls

| Control | How |
|---------|-----|
| Never auto-runs | Only on explicit request |
| Scoped by default | Dex targets specific directories, not whole repo |
| Cost shown upfront | Estimate before running, actual after |
| 120s timeout | Reports partial findings on timeout |
| $1.00 cap | Require explicit confirmation if estimate exceeds $1 |
| No project path | Analysis disabled, Dex explains: "No codebase path set." |

### In-Chat Progress

While analysis runs, show an inline card in the message stream:

```
🔍 Analysing codebase... (12s elapsed, ~$0.04)
📂 server/services/authService.js
📂 server/middleware/auth.js
[Stop]
```

On completion, collapses to a summary line. Dex then responds with interpretation.

---

## 3. AGENTS.md — Project Chat Mode

Add under Operating Modes in `AGENTS.md`:

```markdown
### Project Chat Mode
**Activated when**: Paul is on the Project Chat page for a specific project.
**Purpose**: Discuss, plan, and stage project changes. Canvas captures decisions. Nothing executes until Apply.

**Behaviour rules:**
1. **Discuss before extracting.** Understand the request, challenge if needed, then propose. Don't rush to populate the canvas.
2. **Task descriptions must be implementation-ready.** Every task description includes: what to build, acceptance criteria, files affected, technical approach, edge cases, dependencies. Never write vague one-liners.
3. **Never reference the conversation in descriptions.** Task descriptions are prompts for CLI engines with zero context beyond what's written.
4. **Order tasks by dependency.** Foundation before features, infrastructure before UI.
5. **Flag stage impact.** If new tasks would regress the project stage, say so before extracting.
6. **Challenge scope.** "Is this one task or three?", "This description is too vague for a CLI engine — what specifically should it build?"
7. **Keep canvas clean.** If conversation pivots direction, remove obsolete items and add new ones. Canvas = current plan.
8. **Signal brief impact.** If changes affect the project's direction or scope, note that a brief update will be needed.
9. **Leverage project context.** You have the brief, task statuses, stage, and deliverable summaries. Use them.
10. **Don't over-extract.** Only extract when a concrete decision or task has been agreed. Discussion is not extraction.
```

**Canvas extraction format:**
```
<!--ps:extract
section: proposed_tasks|task_changes|removals|brief_changes|decisions|questions
action: add|update|remove
content: The extracted content
-->
```

---

## 4. Model Selection

Add a "Project Chat Model" setting to the existing `StageSettingsDialog`.

### Where It Lives

`StageSettingsDialog.tsx` already has tabs: Engine & Model, Approvals, Execution, GitHub. The "Engine & Model" tab already has `defaultModel` state and a model picker.

Add a "Chat Model" dropdown below the existing default model selector on the Engine & Model tab. This controls which model powers the project chat gateway session.

### How It Works

- Stored as a new column: `ALTER TABLE projects ADD COLUMN chat_model TEXT;`
- When building the system prompt / sending to gateway, include the model preference via `x-openclaw-model` header (same as `gatewayHttpClient.js` does for pipeline tasks)
- Actually: since Project Chat uses browser-direct gateway (`ChatService.sendMessage`), the model override needs to be passed through `chat.send`. Check if the gateway supports a model param on `chat.send` — if not, use session-level model config via `sessions.patch`.
- Default: project's `default_model`, falling back to the agent's default

### Migration

```sql
ALTER TABLE projects ADD COLUMN chat_model TEXT;
```

---

## 5. System Prompt Quality Enforcement

Enhance `buildProjectChatPrompt()` to include the Task Description Standard:

```
Every task description you write MUST include:
1. What to build — specific functionality, not vague goals
2. Acceptance criteria — what "done" looks like, testable outcomes
3. Files likely affected — where in the codebase this work happens
4. Technical approach — how to implement it (patterns, libraries, APIs)
5. Edge cases — what could go wrong, what to handle
6. Dependencies — what must exist before this task can run

NEVER write one-line descriptions. The CLI engine executing this task has ZERO
context beyond what you write here.
```

The canvas enforces review — CEO sees every description before applying. If a description is thin, they can edit it on the canvas or tell Dex to flesh it out.

---

## New/Modified Files

| File | Change |
|------|--------|
| `server/db/migrations/030_briefs_project_id.sql` | Add `project_id` to `briefs`, `chat_model` to `projects`, analysis cache table |
| `server/services/projectChatService.js` | Add brief versioning logic, analysis orchestration, enhanced prompt builder |
| `server/index.js` | Add `/api/project-chat/:projectId/analyse` endpoint |
| `src/pages/ProjectDetail.tsx` | Brief stage shows tabbed version viewer |
| `src/components/project/StageSettingsDialog.tsx` | Add Chat Model dropdown to Engine & Model tab |
| `src/pages/ProjectChat.tsx` | Analysis trigger UI, progress card, cost display |
| `src/services/ProjectChatService.ts` | Add `triggerAnalysis()`, `getBriefVersions()` |
| `AGENTS.md` (on OC gateway) | Add Project Chat Mode under Operating Modes |

---

## Edge Cases

| Case | Handling |
|------|----------|
| No project path | Analysis disabled. Dex explains: "No codebase path set — nothing to analyse." |
| Analysis timeout (120s) | Report partial findings, note the timeout, offer retry |
| Large repo (10k+ files) | Dex auto-scopes to relevant directories. Over $1 estimate requires confirmation. |
| No prior brief | Offer to create v1.0 from code analysis. If skipped, first applied brief changes become v1.0. |
| Brief version from Ideas Lab | Existing v1.0 from Ideas Lab preserved. Project Chat creates v1.1+. |

---

_Phase B is complete when: CEO can create versioned briefs from project chat, trigger code analysis for accurate discussions, and the agent follows Project Chat Mode behaviour rules._
