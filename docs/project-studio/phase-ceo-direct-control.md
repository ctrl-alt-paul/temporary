# Phase: CEO Direct Control (Project Chat)

_Depends on: GitHub & Project Lifecycle phase (import assessment feeds into Project Chat)._
_Related: CLI Engines phase (Claude Code used for codebase analysis during chat)._

---

## 1. What This Phase Delivers

A persistent conversation panel on the Project Detail page where the CEO talks to Dex to direct project changes in real-time — create/modify/delete tasks, pivot features, discuss architecture, assess imported code, plan refactors.

**Core deliverables:**
1. **Project Chat panel** — side panel on Project Detail, persistent per project
2. **Dex project actions** — create/modify/delete/reorder tasks via conversation
3. **Change briefs** — lightweight spec amendments (v1.1, v1.2) without returning to Ideas Lab
4. **Import assessment chat** — after project import, Dex presents findings and takes direction
5. **Chat history** — auto-summarised, searchable, full transcript preserved
6. **Codebase-aware chat** — Dex can read current project files via Claude Code `--mode plan`

---

## 2. Project Chat Panel

### Layout

Side panel slides in from the right on Project Detail page.

```
┌──────────────────────────────┬──────────────────────────┐
│ Project Detail (60%)         │ Project Chat (40%)       │
│                              │                          │
│ Stage nav, task list,        │ Chat messages             │
│ deliverables — all           │                          │
│ interactive while panel      │ Dex: "I've reviewed the  │
│ is open.                     │ build tasks. Task 3 has  │
│                              │ a dependency on Task 2's │
│ Tasks update in real-time    │ auth module..."          │
│ as Dex makes changes.        │                          │
│                              │ You: "combine tasks 3    │
│ Click any task to expand     │ and 4, they're too       │
│ — works alongside panel.     │ small"                   │
│                              │                          │
│                              │ Dex: "Done. Merged into  │
│                              │ 'Auth + Dashboard' task. │
│                              │ Updated description."    │
│                              │                          │
│                              │ ┌──────────────────────┐ │
│                              │ │ Type a message...    │ │
│                              │ └──────────────────────┘ │
└──────────────────────────────┴──────────────────────────┘
```

### Panel behaviour

- **Opens via** "Chat" button in project header (next to File Explorer, Stage Settings)
- **Persists** — panel state (open/closed) saved per project, restored on revisit
- **Resizable** — drag handle on left edge, min 30%, max 60%
- **Task cards remain interactive** — click to expand, view deliverable, edit, reset
- **Real-time updates** — when Dex creates/modifies/deletes tasks, the task list on the left updates immediately via React Query invalidation
- **Mobile** — full screen overlay (not side panel) with back button to return to project

### Panel header

```
┌──────────────────────────────────────┐
│ 💬 Project Chat          [History ▾] │
│ Session: "Adding dark mode" (active) │
└──────────────────────────────────────┘
```

- **History dropdown** — list of past chat sessions, click to view transcript
- **Session name** — auto-generated from first message, editable

---

## 3. Dex's Project Actions

When the CEO talks in Project Chat, Dex can execute these actions directly on the project. Actions are confirmed in the chat before executing.

### Task operations

| Action | Trigger examples | What Dex does |
|---|---|---|
| Create task | "Add a dark mode feature" | Creates task in appropriate stage, sets priority/description |
| Modify task | "Make task 3 higher priority" | Updates task fields |
| Delete task | "Remove the analytics task" | Deletes queued task (blocks if in_progress/done) |
| Merge tasks | "Combine tasks 3 and 4" | Creates new task with merged description, deletes originals |
| Split task | "Break the dashboard task into smaller pieces" | Creates N new tasks, deletes original |
| Reorder tasks | "Move scaffolding before the API task" | Updates sort_order |
| Change engine | "Use Cursor for the payment task" | Sets `engine_override` on task |
| Change model | "Use Opus for the integration task" | Sets model override |
| Claim task | "I'll handle the auth fix myself" | Sets `manual_in_progress` |

### Document operations

| Action | Trigger examples | What Dex does |
|---|---|---|
| Update spec | "Add a requirement: must support dark mode" | Appends to `docs/spec.md`, creates change brief |
| Update brief | "Change the target from mobile to desktop" | Amends brief content, version increments |
| Update architecture | "We're switching from Postgres to SQLite" | Updates `docs/architecture/CURRENT.md` |
| Add notes | "Note: the CDR API has a 100 req/min limit" | Adds to project notes/decisions log |

### Analysis operations (requires CLI engine)

| Action | Trigger examples | What Dex does |
|---|---|---|
| Analyse codebase | "What's the current state of the auth module?" | Runs Claude Code `--mode plan` to read and summarise |
| Find issues | "Are there any code quality problems?" | Scans via Claude Code, reports findings |
| Suggest tasks | "What needs to be done to add payments?" | Analyses codebase + brief, proposes task plan |
| Review task output | "Is the auth endpoint implemented correctly?" | Reads the deliverable + code, gives opinion |

### Action confirmation

Dex always confirms before executing destructive actions:

```
You: "Delete the analytics tasks"

Dex: "I'll delete these 2 queued tasks:
  - Analytics dashboard (build, medium)
  - Analytics API endpoints (build, medium)
  Confirm? This can't be undone."

You: "yes"

Dex: "Done. 2 tasks removed from build stage."
```

Non-destructive actions (create, reorder) execute immediately with a summary.

---

## 4. Change Briefs

When the CEO wants to modify project direction mid-pipeline without returning to Ideas Lab.

### What they are

Lightweight amendments to the original brief. Version-tracked:
- Original brief: v1.0
- "Add dark mode": v1.1
- "Switch to SQLite": v1.2
- Major pivot: v2.0 (rare — if this big, probably should go through Ideas Lab)

### How they work

1. CEO describes the change in Project Chat
2. Dex drafts a change brief: title, description, impact on existing tasks
3. CEO approves
4. Dex stores it as a brief amendment (linked to project, version-tracked)
5. Dex creates/modifies/deletes tasks based on the change
6. Affected tasks get a badge: "Modified by v1.1"

### DB

```sql
CREATE TABLE brief_amendments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  version TEXT NOT NULL,       -- '1.1', '1.2', '2.0'
  title TEXT NOT NULL,
  content TEXT NOT NULL,        -- markdown description of change
  impact_summary TEXT,          -- what tasks were affected
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);
```

### UI

Project header shows brief version: `Brief v1.2`. Clicking shows version history with diffs.

---

## 5. Import Assessment Chat

When a project is imported (from GitHub or Project Lifecycle phase), Project Chat opens automatically with the assessment.

### Flow

```
[Import completes]
  ↓
Project Chat opens with Dex's assessment:

Dex: "I've scanned plynk-io. Here's what I found:

📊 Assessment
- Tech: Node.js, Express, React, PostgreSQL
- Files: 847 across 12 directories
- Tests: None found
- Code quality: Mixed CJS/ESM, no .gitignore tracking node_modules

🔴 Issues
1. No test framework — untestable
2. Mixed import styles — inconsistent
3. node_modules in git — repo bloat

💡 Suggested approach:
- Phase 1: Cleanup (add .gitignore, standardize imports, add test framework)
- Phase 2: Add tests for existing features
- Phase 3: Then add new features

What would you like to do?"

You: "Start with cleanup, then I want to add a user dashboard"

Dex: "I'll create a task plan:

Build stage (cleanup):
1. Add .gitignore, remove node_modules from tracking
2. Standardize all imports to ESM
3. Add Vitest framework with basic test scaffold

Build stage (feature):
4. User dashboard — backend API endpoints
5. User dashboard — frontend React components
6. User dashboard — data integration

Test stage:
7. Full QA pass

Want me to create these tasks?"
```

---

## 6. Chat History

### Storage

```sql
CREATE TABLE project_chat_sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT,                    -- auto-generated or user-edited
  summary TEXT,                  -- Dex auto-summary on session end
  messages_json TEXT NOT NULL,   -- full transcript as JSON array
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);
```

### Message format

```json
{
  "role": "user" | "assistant",
  "content": "message text",
  "timestamp": "ISO",
  "actions": [
    { "type": "task_created", "task_id": "xxx", "title": "Dark mode" },
    { "type": "task_deleted", "task_id": "yyy" }
  ]
}
```

Actions are embedded in assistant messages — shows exactly what Dex did in response to each message.

### Auto-summary

When a chat session is inactive for 10 minutes or user starts a new one, Dex generates a summary:

```
"Added dark mode feature: 3 new build tasks created, spec updated to v1.1,
auth task reprioritized from medium to high."
```

Stored in `summary` field. Shown in the History dropdown without loading full transcript.

### Search

**Project History tab** (new tab on Project Detail, alongside stages):
- Timeline of: pipeline events + chat summaries + manual work + gate decisions
- Searchable by text
- Filterable by type (chat / pipeline / manual / gate)
- Full chat transcript expandable on click

---

## 7. Codebase-Aware Analysis

For analysis operations, Dex uses Claude Code CLI in read-only mode:

```bash
cd {projectPath}
claude --mode plan -p "Analyse the auth module and summarise its structure, dependencies, and any issues" \
  --allowedTools "Read,Bash(find *),Bash(cat *),Bash(grep *)" \
  --output-format json
```

`--mode plan` = read-only, no file modifications. Safe for analysis during active development.

**When Dex uses this:**
- CEO asks about current code state
- Import assessment
- Task planning for existing codebase
- Pre-build analysis ("what needs to change for dark mode?")

**Cost:** Charged against Claude subscription. Shown in chat: "Analysis cost: $0.04 (Sonnet 4.6)"

---

## 8. How Dex Executes Actions

### Backend: action system

Dex's responses in Project Chat are processed by PS for embedded actions.

```
CEO → message → OC agent (Dex) → response with action tags → PS executes actions
```

Dex's system prompt for Project Chat includes:

```
You are managing project "{name}" in Project Studio.
You can execute these actions by including action tags in your response:

<!--PS_ACTION:create_task {"title":"...","stage":"build","department_id":"engineering","priority":"high","description":"..."}-->
<!--PS_ACTION:delete_task {"task_id":"xxx"}-->
<!--PS_ACTION:update_task {"task_id":"xxx","priority":"critical"}-->
<!--PS_ACTION:merge_tasks {"task_ids":["xxx","yyy"],"new_title":"...","new_description":"..."}-->
<!--PS_ACTION:update_spec {"append":"## Dark Mode\n..."}-->
<!--PS_ACTION:create_amendment {"version":"1.1","title":"Add dark mode","content":"..."}-->

Actions are executed by the system after your response is delivered.
Always confirm destructive actions (delete, merge) before including the tag.
```

PS parses these tags from Dex's response, executes them, then invalidates React Query so the UI updates.

### Frontend: message processing

```javascript
function processAssistantMessage(message) {
  const actions = extractPsActions(message.content)
  const cleanContent = message.content.replace(/<!--PS_ACTION:.*?-->/g, '')

  for (const action of actions) {
    await executeAction(action)  // calls backend API
  }

  // Invalidate queries so UI reflects changes
  queryClient.invalidateQueries(['project-detail', projectId])

  return { ...message, content: cleanContent, actions }
}
```

---

## 9. UI Changes

### Project Detail Header

New "Chat" button:
```
[📁 Files]  [⚙ Settings]  [📋 Log]  [💬 Chat]
```

### Project Chat Panel

See Section 2 layout. Components needed:
- `ProjectChatPanel.tsx` — side panel container, resize handle
- `ChatMessage.tsx` — message bubble with action indicators
- `ChatHistory.tsx` — dropdown listing past sessions
- `ProjectHistory.tsx` — timeline tab with search

### Project Detail — History Tab

New tab in the stage navigation area:
```
📋 Spec  |  🎨 Design  |  🔨 Build  |  🧪 Test  |  🚀 Launch  |  📜 History
```

History tab shows unified timeline (not stage-specific).

---

## 10. Backend Changes

### New Files

| File | Purpose | Est. Lines |
|---|---|---|
| `server/services/projectChatService.js` | Chat session CRUD, action parsing/execution, auto-summary | ~250 |
| `server/db/migrations/022_project_chat.sql` | Chat sessions + brief amendments tables | ~15 |
| `src/components/project/ProjectChatPanel.tsx` | Side panel UI | ~300 |
| `src/components/project/ChatMessage.tsx` | Message bubble + action indicators | ~80 |
| `src/components/project/ChatHistory.tsx` | Session list dropdown | ~60 |
| `src/components/project/ProjectHistory.tsx` | Unified timeline with search | ~200 |
| `tests/project-chat.test.ts` | Tests | ~100 |

### Modified Files

| File | Changes |
|---|---|
| `server/index.js` | Chat endpoints: send message, list sessions, get transcript |
| `server/services/orchestratorService.js` | `buildProjectChatPrompt()` — system prompt with project context + action tags |
| `src/pages/ProjectDetail.tsx` | Chat button, panel integration, History tab |
| `src/services/ProjectService.ts` | Chat API functions |

### DB Migration 022

```sql
CREATE TABLE project_chat_sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT,
  summary TEXT,
  messages_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE brief_amendments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  impact_summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX idx_chat_sessions_project ON project_chat_sessions(project_id);
CREATE INDEX idx_brief_amendments_project ON brief_amendments(project_id);
```

---

## 11. Edge Cases

| Edge Case | Handling |
|---|---|
| Dex creates task in completed stage | Stage badge updates to show queued tasks (already built) |
| Dex deletes a running task | Blocked — only queued tasks can be deleted via chat |
| Dex modifies a done task | Blocked — done tasks are immutable (use reset first) |
| Action tag malformed | PS logs warning, skips action, Dex response still shown |
| Multiple actions in one message | Executed sequentially in order they appear |
| CEO and pipeline both active | Chat actions only modify queued tasks. Running tasks unaffected. |
| Chat session during pipeline run | Allowed — CEO can create future tasks while pipeline runs current ones |
| Analysis on large codebase | Claude Code `--mode plan` handles file reading. Timeout at 120s. |
| Chat cost tracking | Uses OC agent session — tracked in existing session cost system |
| Import assessment finds nothing wrong | Dex says so and asks what features to add |
| CEO asks Dex to do something outside scope | Dex explains it can't (e.g. "I can't deploy — that's the ops stage") |
| Multiple concurrent chat sessions | Not supported — one active session per project. Start new to archive current. |
| Offline / gateway down | Chat unavailable. Clear message: "Gateway not connected" |

---

## 12. Rollout Plan

1. DB migration — chat sessions + brief amendments tables
2. `projectChatService.js` — action parsing, session CRUD, auto-summary
3. `ProjectChatPanel.tsx` — side panel UI with messages
4. Wire into OC agent — system prompt with project context + action tags
5. Action execution — task CRUD, spec updates, amendment creation
6. Chat history — session list, transcript viewer
7. Project History tab — unified timeline
8. Codebase analysis — Claude Code `--mode plan` integration
9. Test on active project — create/modify tasks via chat

---

_Last updated: 2026-03-28_
