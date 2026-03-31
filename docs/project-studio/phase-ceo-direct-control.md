# Phase: CEO Direct Control (Project Chat)

_Depends on: GitHub & Project Lifecycle phase (import assessment feeds into Project Chat)._
_Related: CLI Engines phase (Claude Code used for codebase analysis during chat)._

---

## 1. What This Phase Delivers

A persistent conversation panel on the Project Detail page where the CEO talks to Dex to direct project changes — discuss features, plan tasks, assess imported code, pivot direction — with a **Change Canvas** that accumulates proposed changes for review before anything executes.

This mirrors the Ideas Lab pattern: chat to explore, canvas to capture, review before committing. The difference is Ideas Lab is pre-project (exploratory) and Project Chat is in-project (operational).

**Core deliverables:**
1. **Project Chat panel** — side panel on Project Detail with Change Canvas, persistent per project
2. **Change Canvas** — structured staging area for proposed tasks, modifications, removals, and brief amendments
3. **Canvas Apply flow** — batch review and selective execution of accumulated changes
4. **Change briefs** — lightweight spec amendments (v1.1, v1.2) without returning to Ideas Lab
5. **Import assessment chat** — after project import, Dex presents findings and populates canvas with proposed plan
6. **Chat history** — session management with summary on close, full transcript preserved
7. **Codebase analysis** — on-demand Claude Code `--mode plan` for reading project source files
8. **Model selection** — choose which model powers the chat (Opus, Sonnet, etc.)

---

## 2. Project Chat Panel

### Desktop Layout — Split with Canvas

```
┌──────────────────────────────┬──────────────────────────┐
│ Project Chat (55%)           │ Change Canvas (45%)       │
│                              │                           │
│ You: "I want to add dark     │ 📋 Proposed Tasks (3)     │
│ mode to this app"            │ ┌─────────────────────┐   │
│                              │ │ [Build] Theme system │   │
│ Dex: "Good idea. The app     │ │ CSS variable-based   │   │
│ currently uses hardcoded     │ │ theming with light/   │   │
│ colors in tailwind. I'd      │ │ dark presets...       │   │
│ suggest a theme system       │ │ ⏱ Est: medium        │   │
│ rather than just dark mode   │ │ [Edit] [Remove]      │   │
│ — more flexible..."          │ ├─────────────────────┤   │
│                              │ │ [Build] Toggle comp  │   │
│ You: "yeah do that instead"  │ │ Settings panel       │   │
│                              │ │ switcher, respects   │   │
│ Dex: "I'll also need test    │ │ OS preference...     │   │
│ tasks. And this means the    │ │ [Edit] [Remove]      │   │
│ build stage reopens since    │ ├─────────────────────┤   │
│ we're already in test."      │ │ [Test] Theme QA      │   │
│                              │ │ Verify light/dark    │   │
│                              │ │ across all pages...  │   │
│                              │ │ [Edit] [Remove]      │   │
│                              │ └─────────────────────┘   │
│                              │                           │
│                              │ 📝 Brief Amendment        │
│                              │ ┌─────────────────────┐   │
│                              │ │ v1.1: Theme system   │   │
│                              │ │ Dark mode + OS pref  │   │
│                              │ │ [Edit]               │   │
│                              │ └─────────────────────┘   │
│                              │                           │
│                              │ ⚠️ Impact                 │
│                              │ ┌─────────────────────┐   │
│                              │ │ 🔙 Build stage will  │   │
│                              │ │ reopen (3 new tasks) │   │
│                              │ │ ⏱ +1 test task      │   │
│                              │ └─────────────────────┘   │
│                              │                           │
│ ┌──────────────────────────┐ │ ┌─────────────────────┐   │
│ │ Message...               │ │ │ ✅ Review & Apply (5)│   │
│ └──────────────────────────┘ │ └─────────────────────┘   │
└──────────────────────────────┴──────────────────────────┘
```

### Mobile Layout — Tabbed

Full-screen overlay (not side panel) with back button to return to project. Two tabs:

```
[Chat]  [Canvas (5)]

// Badge count shows pending canvas items
// "Review & Apply" button at bottom of Canvas tab
// Back button returns to Project Detail
```

Same component set as desktop, just stacked vertically with tab switching.

### Panel Behaviour

- **Opens via** "Chat" button in project header (next to File Explorer, Stage Settings)
- **Persists** — panel state (open/closed) saved per project, restored on revisit
- **Resizable** — drag handle between chat and canvas, min 30% / max 70% either side
- **Project Detail remains interactive** — click to expand tasks, view deliverables, edit, reset
- **Real-time updates** — when canvas changes are applied, the task list updates immediately via React Query invalidation
- **Existing dialogs** (FileExplorer, CliSession, StageSettings, PipelineLog) are modals that overlay on top of the chat panel — no conflict

### Panel Header

```
┌──────────────────────────────────────────────────────────────┐
│ 💬 Project Chat   [🔍 Analyse]  [🤖 Model ▾]  [History ▾]  │
│ Session: "Adding dark mode" (active)                         │
└──────────────────────────────────────────────────────────────┘
```

- **🔍 Analyse** — codebase analysis dropdown (see Section 7)
- **🤖 Model** — model picker for this chat session (see Section 8)
- **History ▾** — list of past chat sessions, click to view transcript
- **Session name** — auto-generated from first message, editable
- On mobile: Analyse and Model move into overflow menu (⋯)

---

## 3. Change Canvas

The canvas is the core innovation. Instead of Dex executing changes immediately, changes accumulate on the canvas for CEO review. Nothing modifies the project until explicitly applied.

### Canvas Sections

| Section | What Goes Here | Example |
|---|---|---|
| **📋 Proposed Tasks** | New tasks grouped by stage, with full descriptions | `[Build] Theme system — CSS variable-based theming with light/dark presets...` |
| **✏️ Task Changes** | Modifications to existing tasks | `Merge "Auth endpoints" + "Auth middleware" → "Auth system" (priority: high)` |
| **🗑️ Removals** | Tasks to delete | `Remove "Analytics dashboard" — descoped per CEO` |
| **📝 Brief Amendment** | Scope change summary | `v1.1: Add theme system — dark mode support with OS detection` |
| **🏗️ Architecture Notes** | Technical decisions | `Switching from inline styles to CSS variables for theming` |
| **⚠️ Impact** | What's affected by these changes | `Stage regression: Build stage will reopen (currently in Test)` |
| **❓ Open Questions** | Unresolved items blocking commit | `Do we want theme presets beyond light/dark?` |

### Canvas Behaviour

- **Persists across sessions** — canvas is project-level, not session-level. Start a new chat session and pending canvas items carry over.
- **New session prompt** — if there are pending canvas items from a previous session: "You have 3 pending changes on the canvas from yesterday. Continue with those, or clear and start fresh?"
- **Conversation pivots** — if the conversation changes direction, Dex removes obsolete items and adds new ones. Canvas always reflects the *current* plan.
- **Drag-to-reorder** — proposed tasks within each stage can be reordered by dragging. On apply, `sort_order` matches canvas position.
- **Inline editing** — click any canvas item to edit its content, priority, engine, or description directly.

### Proposed Tasks — Ordering

Dex orders tasks by **dependency and logical sequence**, not by the order they were discussed. Foundation before features, infrastructure before UI. If Dex gets the order wrong, the CEO drags to reorder before applying.

```
📋 Proposed Tasks

[Build]
  1. Theme system infrastructure    ← drag handle
  2. Blue theme preset              ← drag handle
  3. Theme toggle component         ← drag handle

[Test]
  1. Theme QA pass                  ← drag handle
```

Tasks across stages have implicit ordering (Build before Test). Dex only needs to get ordering right *within* each stage.

### Canvas Storage

```sql
CREATE TABLE project_chat_canvas (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  section TEXT NOT NULL,           -- 'proposed_tasks', 'task_changes', 'removals', 'brief_amendment', 'architecture', 'impact', 'questions'
  action TEXT NOT NULL DEFAULT 'add',  -- 'add', 'update', 'remove'
  content TEXT NOT NULL,           -- JSON for tasks, plain text for others
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_message_id TEXT,          -- links back to the chat message that created this
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX idx_canvas_project ON project_chat_canvas(project_id);
```

Canvas is cleared on successful Apply. Individual items can be removed by the CEO or by Dex (via `remove` action on extraction tags).

---

## 4. Apply Flow — The Gate

When the CEO taps **Review & Apply**, they get a proper review screen — not a simple confirmation dialog.

### Review Screen

```
┌─────────────────────────────────────────────────┐
│ 📋 Review Changes                    [Cancel]    │
│                                                  │
│ Creating 3 tasks:                                │
│ ┌──────────────────────────────────────────────┐ │
│ │ ☑ [Build] Theme system                       │ │
│ │   CSS variable-based theming with light/dark │ │
│ │   presets, auto-detect OS preference...      │ │
│ │   Engine: Claude Code | Priority: High       │ │
│ ├──────────────────────────────────────────────┤ │
│ │ ☑ [Build] Theme toggle component             │ │
│ │   Settings panel switcher, respects OS...    │ │
│ │   Engine: Claude Code | Priority: Medium     │ │
│ ├──────────────────────────────────────────────┤ │
│ │ ☑ [Test] Theme QA pass                       │ │
│ │   Verify light/dark across all pages...      │ │
│ │   Engine: OpenClaw | Priority: Medium        │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│ Brief amendment:                                 │
│ ☑ v1.1: Theme system — dark mode + OS detect    │
│                                                  │
│ ⚠️ Impact:                                       │
│ • Build stage will reopen (currently in Test)    │
│ • 2 existing test tasks will be requeued         │
│                                                  │
│ ☐ Select all  │  3/3 tasks, 1 amendment          │
│                                                  │
│        [Apply Selected]    [Back to Chat]         │
└─────────────────────────────────────────────────┘
```

### Apply Behaviour

- **Checkboxes** — deselect items you don't want yet (partial apply)
- **Editable** — click any task to edit description, stage, priority, engine before applying
- **Impact warnings** — stage regression, requeued tasks, dependency conflicts shown prominently
- **Partial apply** — apply 2 of 5 items, remaining stay on canvas for later
- **Batch execution** — all selected items execute in a single DB transaction
- **Applied items log** — each applied canvas item records which tasks were created/modified, stored for undo

### Undo After Apply

Apply creates a snapshot: timestamp + list of created task IDs + amendments. An **"Undo Last Apply"** button appears in the canvas header for 5 minutes after applying. Clicking it:
- Deletes created tasks
- Reverts modified tasks to pre-apply state
- Removes the brief amendment

Undo expires after 5 minutes, or if any pipeline activity starts on the applied tasks (at that point changes are committed).

---

## 5. Dex's Actions — Canvas vs Immediate

Not all actions go through the canvas. Low-risk operational changes execute immediately.

### Canvas-Staged (review first)

These accumulate on the canvas. Nothing executes until Apply.

| Action | Trigger examples | Canvas section |
|---|---|---|
| Create task | "Add a dark mode feature" | proposed_tasks |
| Delete task | "Remove the analytics task" | removals |
| Merge tasks | "Combine tasks 3 and 4" | proposed_tasks (new) + removals (originals) |
| Split task | "Break the dashboard into smaller pieces" | proposed_tasks (new pieces) + removals (original) |
| Brief amendment | "Add dark mode to the requirements" | brief_amendment |
| Architecture change | "We're switching from Postgres to SQLite" | architecture |

### Immediate (no canvas needed)

These execute directly with a confirmation in chat.

| Action | Trigger examples | What Dex does |
|---|---|---|
| Reorder tasks | "Move scaffolding before the API task" | Updates sort_order |
| Change priority | "Make task 3 higher priority" | Updates priority field |
| Change engine | "Use Cursor for the payment task" | Sets engine_override |
| Change model | "Use Opus for the integration task" | Sets model_override |
| Add notes | "Note: the CDR API has 100 req/min limit" | Adds to project decisions log |
| Claim task | "I'll handle the auth fix myself" | Sets manual_in_progress |

---

## 6. Extraction System

### How Dex Populates the Canvas

Dex's responses are processed server-side for embedded extraction tags. The pattern mirrors Ideas Lab's `<!--canvas:extract-->` system.

### Tag Format

```
<!--PS_EXTRACT
section: proposed_tasks|task_changes|removals|brief_amendment|architecture|impact|questions
action: add|update|remove
content: JSON for tasks, plain text for others
-->
```

**Task content JSON:**
```json
{
  "title": "Theme system",
  "stage": "build",
  "priority": "high",
  "description": "THOROUGH multi-line description (see Task Description Standard below)",
  "engine": "claude-code"
}
```

### Immediate Action Tags

For non-canvas actions, Dex uses a different tag that executes server-side immediately:

```
<!--PS_IMMEDIATE:reorder {"task_id":"xxx","sort_order":2}-->
<!--PS_IMMEDIATE:set_priority {"task_id":"xxx","priority":"high"}-->
<!--PS_IMMEDIATE:set_engine {"task_id":"xxx","engine":"cursor"}-->
```

### Server-Side Processing Flow

```
1. CEO sends message via browser
2. Browser calls POST /api/project-chat/:projectId/message
3. Server builds system prompt (buildProjectChatPrompt) with project context + canvas state
4. Server prepends system prompt to user message
5. Server sends to OC gateway via chat.send (sessionKey: project-chat:{projectId})
6. Browser polls chat.history every 2s while streaming (same pattern as Chat page)
7. On gateway 'final' event:
   a. Server fetches the assistant response from gateway
   b. Server parses PS_EXTRACT tags → adds items to project_chat_canvas table
   c. Server parses PS_IMMEDIATE tags → executes directly (task updates, etc.)
   d. Server strips all tags from the display text
   e. Server returns clean message + extraction results + immediate action results to browser
8. Browser invalidates React Query → canvas updates, task list updates
```

### Tag Security

- Only parse extraction/immediate tags from **assistant** messages, never user messages
- Tags never reach the browser — stripped server-side before response delivery
- Malformed tags: log warning, skip, show Dex's response without the broken tag

### Streaming

Chat streams in real-time using the same pattern as the Chat page:
- `chat.send` via gateway WebSocket
- Poll `chat.history` every 2s while `isStreaming` is true
- On `final` event: stop polling, trigger server-side extraction parsing
- Hide HTML comments (`<!--...-->`) in the markdown renderer during streaming so extraction tags don't flash

---

## 7. Task Description Standard

This is critical. Task descriptions are the **prompt** that CLI engines receive when executing. A vague description produces garbage code. A detailed description produces working code.

### System Prompt Enforcement

The `buildProjectChatPrompt()` function includes this in every message:

```
Every task description you write MUST include:

1. **What to build** — specific functionality, not vague goals
2. **Acceptance criteria** — what "done" looks like, testable outcomes
3. **Files likely affected** — where in the codebase this work happens
4. **Technical approach** — how to implement it (patterns, libraries, APIs)
5. **Edge cases** — what could go wrong, what to handle
6. **Dependencies** — what must exist before this task can run

NEVER write one-line descriptions. NEVER say "as discussed" or reference
this conversation. The description must be fully self-contained — the CLI
engine executing this task has ZERO context beyond what you write here.
```

### Example

❌ Bad: `"Add a theme system with dark mode"`

✅ Good: `"Build a CSS variable-based theme system. Create a ThemeProvider context (src/contexts/ThemeContext.tsx) that wraps the app and exposes theme ('light' | 'dark') and setTheme(). Define colour tokens as CSS custom properties in src/styles/themes.ts — at minimum: bg-primary, bg-secondary, bg-tertiary, text-primary, text-secondary, accent-cyan, accent-red, border. Apply them in index.css as :root (light) and [data-theme='dark'] overrides. Auto-detect OS preference via prefers-color-scheme media query on first load. Persist selection to localStorage key 'ps-theme'. All existing Tailwind colour classes (bg-bg-primary etc.) must continue working — map them to the CSS variables. Do not break any existing component styling. Acceptance: toggling theme changes all surfaces, persists across reload, respects OS preference on first visit."`

### Canvas Review Gate

The canvas enforces quality — the CEO sees every full description before applying. If a description is thin:
- Edit it directly on the canvas
- Or tell Dex in chat: "task 2 is too vague, add the error handling requirements and specify which API endpoints"
- Dex updates the canvas item via an `update` extraction

---

## 8. Codebase Analysis

On-demand analysis via Claude Code `--mode plan` (read-only, no file modifications). **Never runs automatically** — only on explicit request or button click.

### Triggers

**1. Dex detects a code-related question:**
```
You: "Is the payments endpoint handling errors properly?"

Dex: "I'll need to scan the codebase to answer that.
      📂 Scope: server/routes/payments*, server/services/payment*
      ⏱ ~20-40s | 💰 ~$0.03-0.08

      [Analyse]  [Skip — answer from what I know]"
```

Two inline buttons. **Analyse** kicks off the scan. **Skip** means Dex answers from DB context only.

**2. Explicit request:**
```
You: "Analyse the codebase"

Dex: "What should I focus on?

      [Full scan]  [Specific area...]"
```

**3. Analyse button in panel header:**
```
┌─────────────────────────────┐
│ 🔍 Analyse Codebase         │
│                              │
│ [📊 Full overview      ]     │
│ [🎯 Specific area...   ]     │
│ [🐛 Find issues        ]     │
│ [📋 Suggest tasks      ]     │
│                              │
│ Last analysis: 2h ago        │
│ Project path: ~/projects/app │
└─────────────────────────────┘
```

### In-Chat Progress

Analysis takes 20-60s. Shown as an inline card in the message stream:

```
┌─────────────────────────────────────────────┐
│ 🔍 Analysing codebase...                     │
│                                              │
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░  Reading files...      │
│                                              │
│ 📂 server/services/authService.js            │
│ 📂 server/middleware/auth.js                 │
│ 📂 server/routes/auth.js                     │
│                                              │
│ ⏱ 12s elapsed | 💰 ~$0.04 so far            │
│                                              │
│ [Stop]                                       │
└─────────────────────────────────────────────┘
```

On completion, collapses into the response:

```
🔍 Analysis complete (34s, $0.06) — 8 files scanned

The auth module is mostly solid but has two issues:
1. No token refresh — JWTs expire but there's no refresh endpoint.
2. Missing rate limiting — /auth/login has no brute-force protection.

Want me to create tasks for these fixes?
```

If the CEO says "yes", Dex extracts tasks to the canvas.

### Implementation

Analysis runs through `cliEngineService.js` (which already manages Claude Code as a child process), but in a lightweight "analysis mode" path:
- `--mode plan` flag (read-only)
- `--allowedTools "Read,Bash(find *),Bash(cat *),Bash(grep *)"` (read-only tools)
- `--output-format json`
- Results fed back to Dex as context for the response

**Two-turn flow:**
1. User asks about code → Dex responds with confirmation + `<!--PS_ANALYSE:{"query":"...","scope":"..."}-->`
2. Server catches the tag, runs analysis, feeds results back to Dex as a follow-up
3. Dex interprets findings, responds with summary + extraction tags for any proposed tasks

### Efficiency Controls

| Control | How |
|---|---|
| **Never auto-runs** | Only on explicit ask or button click |
| **Scoped by default** | Dex targets specific directories, not the whole repo |
| **Cached results** | Analysis results stored with timestamp. Same area within 1h uses cache. |
| **Cost shown upfront** | Estimate before running, actual cost shown after |
| **Stop button** | Abort mid-analysis |
| **No panel-open trigger** | Opening chat loads DB context only — zero extra cost |
| **Cost cap** | If estimate exceeds $1.00, require explicit confirmation |
| **Large repo handling** | 10k+ files: Dex auto-scopes to top-level structure + relevant directories |
| **No project path** | Analyse button disabled when project.path is null (e.g. new project with no code yet) |

### Timeout & Failure

- 120s timeout (configurable)
- On timeout: Dex reports what it found so far, notes the timeout
- On failure: error card in chat, offer to retry
- Partial results still usable — add whatever findings to canvas

---

## 9. Model Selection

The chat panel header includes a model picker dropdown allowing the CEO to choose which model powers the conversation.

### UI

```
[🤖 Sonnet 4.6 ▾]
```

Dropdown lists available models from `models.list` gateway endpoint. Current model shown in the button. Defaults to the agent's configured model (Opus).

### How It Works

Model override is sent per-session. When the CEO selects a different model:
- Store the selection against the session key
- Subsequent `chat.send` calls include the model preference
- Model can be changed mid-conversation
- Selection persists for the session, resets to default on New Session

### Motivation

Allows testing whether Sonnet can handle task planning as well as Opus for this use case, at significantly lower cost. CEO decides per-conversation.

---

## 10. System Prompt Architecture

### Two Layers — No Duplication

**Layer 1: AGENTS.md Mode** (loaded by OC gateway at session start)

Sets behavioural tone. Added to AGENTS.md under Operating Modes:

```markdown
### Project Chat Mode
**Activated when**: Paul is on Project Chat panel, or says "let's plan changes"
**Purpose**: Discuss, plan, and stage project changes with full review before execution.

**Behaviour rules:**
1. Think before extracting — discuss the request, challenge if needed, then propose.
2. Task descriptions must be implementation-ready and self-contained.
3. Never reference the conversation in task descriptions.
4. Order tasks by dependency, not discussion order.
5. Flag stage impact before extracting.
6. Challenge scope: "Is this one task or three?", "This is too vague for a CLI engine."
7. Keep canvas clean — if conversation pivots, remove obsolete items.
8. Don't rush to extract — flesh out the idea first.
```

**Layer 2: buildProjectChatPrompt()** (server-side, sent per message)

Provides the mechanical instructions — canvas state, extraction format, project context. Built by `projectChatService.js` and prepended to every user message (same pattern as Ideas Lab's `buildIdeasLabSystemPrompt()`).

Includes:
- Project name, brief, current amendments
- All stages + tasks (title, status, stage, priority — NOT full descriptions to control token budget)
- Current canvas state (pending items not yet applied)
- PS_EXTRACT and PS_IMMEDIATE tag formats with rules
- Task Description Standard (Section 7)
- Which actions are canvas-staged vs immediate (Section 5)

### Token Budget

A project with 30 tasks could generate a large system prompt. To control costs:
- Task list in prompt shows **title + status + stage + priority only** — not full descriptions
- Full task descriptions are only included for tasks the CEO is actively discussing
- Dex can request full details for specific tasks if needed: `<!--PS_QUERY:task_detail {"task_id":"xxx"}-->`
- Canvas state is compact: section headers + item titles + short summaries

### Session Key

`project-chat:{projectId}` — unique per project. OC gateway treats each as an independent session with separate conversation history.

---

## 11. Change Briefs

When the CEO wants to modify project direction mid-pipeline without returning to Ideas Lab.

### What They Are

Lightweight amendments to the original brief. Version-tracked:
- Original brief: v1.0
- "Add dark mode": v1.1
- "Switch to SQLite": v1.2
- Major pivot: v2.0 (rare — if this big, probably should go through Ideas Lab)

### How They Work

1. CEO describes the change in Project Chat
2. Dex drafts a change brief and extracts it to the canvas (brief_amendment section)
3. CEO reviews on canvas, edits if needed
4. CEO applies — brief amendment stored, version auto-incremented
5. Related task changes from the same canvas Apply are linked to the amendment

### Version Numbering

Auto-incremented by `projectChatService.js`. Query max version for project, bump minor. No manual version entry — prevents duplicates like two v1.1 entries.

### DB

```sql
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
```

### UI

Project header shows brief version: `Brief v1.2`. Clicking shows version history with diffs.

---

## 12. Import Assessment Chat

When a project is imported (from GitHub or Project Lifecycle phase), Project Chat opens automatically with a codebase assessment.

### Flow

```
[Import completes]
  ↓
Project Chat opens. Codebase analysis runs automatically (this is the one exception
to the "never auto-run" rule — it's triggered by the import action, not panel open).
  ↓
Dex presents assessment in chat. Findings auto-populate the canvas:

Chat:
  Dex: "I've scanned plynk-io. Here's what I found:

  📊 Assessment
  - Tech: Node.js, Express, React, PostgreSQL
  - Files: 847 across 12 directories
  - Tests: None found
  - Code quality: Mixed CJS/ESM, no .gitignore tracking node_modules

  🔴 Issues
  1. No test framework
  2. Mixed import styles
  3. node_modules in git

  I've added cleanup and feature tasks to the canvas. Review and adjust,
  then apply when ready."

Canvas (auto-populated):
  📋 Proposed Tasks:
    [Build] Add .gitignore, remove node_modules from tracking
    [Build] Standardize all imports to ESM
    [Build] Add Vitest framework with basic test scaffold
  🏗️ Architecture:
    Node.js + Express + React + PostgreSQL
  ❓ Questions:
    What features should we add after cleanup?
```

Assessment results are **cached** against the project — stored so Dex doesn't re-scan every time chat opens. Cache invalidates when new commits are detected since last scan.

CEO then chats to refine: "I also want to add a user dashboard" → Dex adds more tasks to canvas → CEO reviews all, applies when ready.

---

## 13. Chat History

### Session Management

One active session per project. Starting a new session:
1. Dex generates a summary of the current session
2. Current session archived to `project_chat_sessions` table
3. New session starts with fresh OC gateway context (via `/new` command on session key)
4. Canvas items persist (they're project-level, not session-level)

Summary is generated on **explicit action only** — "New Session" button or panel close. No inactivity timers.

### Storage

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
```

### Message Format

```json
{
  "role": "user" | "assistant",
  "content": "message text",
  "timestamp": "ISO",
  "extractions": [
    { "section": "proposed_tasks", "action": "add", "title": "Theme system" }
  ],
  "immediateActions": [
    { "type": "set_priority", "task_id": "xxx", "value": "high" }
  ]
}
```

Extractions and actions embedded in messages show exactly what Dex did in response to each message.

### History Dropdown

In the panel header. Shows past sessions with summary text, click to view full transcript (read-only). Active session always at top.

---

## 14. What Dex Knows Without Analysis (Free)

Most conversations won't need codebase analysis. The system prompt includes DB context at no extra cost:

| Source | What Dex Gets |
|---|---|
| Project brief + amendments | Goals, requirements, constraints |
| Task list with statuses | What's done, queued, failed, in progress |
| Deliverable summaries | What each completed task produced |
| Stage settings | Engine preferences, timeouts |
| Recent pipeline events | What ran, passed, failed |
| Spec + architecture docs | If stored in PS |
| Current canvas state | Pending proposed changes |

This is sufficient for: task management, reordering, priority changes, brief amendments, planning discussions, and most operational work.

Analysis is only needed when asking about **what the actual source code looks like** right now.

---

## 15. Edge Cases

| Edge Case | Handling |
|---|---|
| **Stage regression** | New Build tasks when project is in Test stage: Dex warns in Impact section. On Apply, pipeline state rolls back to Build. Existing queued Test tasks stay queued. If a Test task is currently *running*, Apply is blocked until it finishes or is aborted. |
| **Task description quality** | Canvas enforces review. CEO can edit directly or tell Dex to flesh it out. System prompt enforces the Task Description Standard. |
| **Conversation pivots** | "Forget dark mode, let's do i18n instead" — Dex removes dark mode items from canvas, adds i18n items. Canvas = current plan, not discussion history. |
| **Multiple sessions, persistent canvas** | Canvas persists across sessions. New session shows: "You have 3 pending changes on the canvas. Continue or clear?" |
| **Pipeline running during chat** | Allowed. New tasks created as queued. Pipeline picks them up after current task. If pipeline finishes a stage and auto-advances while unapplied canvas items target that stage, warn on Apply: "Build stage just completed. Applying will reopen it." |
| **Canvas item dependencies** | Dex notes dependencies. On Apply, dependent tasks get higher sort_order. v1: implicit via ordering. Explicit dependency tracking is future. |
| **Descriptions reference chat** | System prompt forbids it: "Never reference this conversation. Descriptions must be self-contained." |
| **Analysis timeout** | 120s timeout. Dex reports partial findings, notes the timeout. Offer retry. |
| **Analysis cost runaway** | 10k+ file repo: Dex auto-scopes. Over $1.00 estimate: require explicit confirmation. |
| **No project path** | Analyse button disabled. Dex responds: "No codebase yet — nothing to analyse." |
| **Delete running task via canvas** | Blocked — removals section only accepts queued tasks. Dex explains: "Can't remove [task] — it's currently running." |
| **Modify done task** | Blocked — done tasks are immutable. Dex suggests reset first. |
| **Malformed extraction tag** | Server logs warning, skips that tag. Dex's response still shown. Other valid tags in same message still processed. |
| **Multiple extractions in one message** | All parsed and added to canvas in order. |
| **Extraction tag in user message** | Ignored — server only parses tags from assistant messages. |
| **Undo after Apply** | 5-minute window. Creates snapshot of created task IDs + amendments. Undo reverses the batch. Expires after 5 min or any pipeline activity on those tasks. |
| **Apply then pipeline auto-advances** | If Build stage completes and auto-advances to Test while unapplied Build tasks exist on canvas, warn on next Apply. |
| **Gateway disconnect mid-response** | No fallback extraction. The message is lost. Dex's next response starts fresh. CEO can re-request if needed — canvas state was not modified. |
| **Offline / gateway down** | Chat unavailable. Clear message: "Gateway not connected." Canvas is still viewable (it's stored in PS DB, not gateway). |
| **Project archived with pending canvas** | Canvas persists — project can be unarchived. |
| **Project deleted** | CASCADE delete removes canvas, sessions, amendments. |
| **Session key collision** | `project-chat:{projectId}` uses UUID — unique. New Session archives current then reuses same key via OC gateway `/new`. |

---

## 16. Backend Changes

### New Files

| File | Purpose | Est. Lines |
|---|---|---|
| `server/services/projectChatService.js` | Canvas CRUD, extraction parsing, Apply execution, session management, prompt builder, analysis orchestration, undo snapshots | ~400 |
| `server/services/projectChatExtractor.js` | Parse `PS_EXTRACT` and `PS_IMMEDIATE` tags from assistant responses (mirrors `canvasExtractor.js` pattern) | ~120 |
| `server/db/migrations/028_project_chat.sql` | Chat sessions + canvas + brief amendments tables | ~30 |
| `src/components/project/ProjectChatPanel.tsx` | Split panel: chat + canvas, resize handle, mobile tabbed view | ~400 |
| `src/components/project/ChangeCanvas.tsx` | Canvas sections, drag-to-reorder, inline edit, Review & Apply button | ~350 |
| `src/components/project/CanvasApplyDialog.tsx` | Review screen with checkboxes, editing, impact warnings, Apply/Undo | ~250 |
| `src/components/project/ChatMessage.tsx` | Message bubble with extraction/action indicators | ~80 |
| `src/components/project/ChatHistory.tsx` | Session list dropdown, transcript viewer | ~80 |
| `src/components/project/AnalysisCard.tsx` | Inline progress card for codebase analysis | ~100 |
| `src/services/ProjectChatService.ts` | Frontend API functions for chat, canvas, apply, analysis | ~150 |
| `src/hooks/useProjectChat.ts` | Hook: streaming state, gateway events, message handling (reuses patterns from IdeasLab/Chat page) | ~200 |
| `tests/project-chat.test.ts` | Canvas, extraction parsing, Apply, undo, edge cases | ~200 |

### Modified Files

| File | Changes |
|---|---|
| `server/index.js` | Endpoints: send message, canvas CRUD, apply, undo, analysis trigger, sessions list, model selection |
| `src/pages/ProjectDetail.tsx` | Chat button in header, panel integration |
| `AGENTS.md` | Add Project Chat Mode under Operating Modes |

### DB Migration 028

```sql
-- Project chat canvas — staging area for proposed changes
CREATE TABLE project_chat_canvas (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  section TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'add',
  content TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Chat session history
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

-- Brief amendments — versioned scope changes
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

-- Apply snapshots for undo
CREATE TABLE project_chat_apply_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  created_task_ids TEXT NOT NULL DEFAULT '[]',  -- JSON array of task IDs
  created_amendment_ids TEXT NOT NULL DEFAULT '[]',  -- JSON array
  modified_tasks_snapshot TEXT,  -- JSON of pre-modification task states
  applied_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,  -- 5 minutes after applied_at
  consumed INTEGER NOT NULL DEFAULT 0,  -- 1 if undone or expired
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Analysis cache
CREATE TABLE project_analysis_cache (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  scope TEXT,  -- directory/file pattern analysed
  result TEXT NOT NULL,  -- analysis output
  commit_hash TEXT,  -- git hash at time of analysis, for invalidation
  cost_usd REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX idx_canvas_project ON project_chat_canvas(project_id);
CREATE INDEX idx_chat_sessions_project ON project_chat_sessions(project_id);
CREATE INDEX idx_brief_amendments_project ON brief_amendments(project_id);
CREATE INDEX idx_apply_snapshots_project ON project_chat_apply_snapshots(project_id);
CREATE INDEX idx_analysis_cache_project ON project_analysis_cache(project_id);
```

---

## 17. Rollout Plan

1. **DB migration** — 028: canvas, sessions, amendments, snapshots, analysis cache
2. **Extraction parser** — `projectChatExtractor.js`: parse PS_EXTRACT and PS_IMMEDIATE tags
3. **Chat service** — `projectChatService.js`: canvas CRUD, prompt builder, session management
4. **AGENTS.md** — add Project Chat Mode under Operating Modes
5. **Frontend hook** — `useProjectChat.ts`: streaming, gateway events, message handling
6. **Chat panel** — `ProjectChatPanel.tsx`: split view with chat messages
7. **Change Canvas** — `ChangeCanvas.tsx`: sections, drag-to-reorder, inline edit
8. **Apply flow** — `CanvasApplyDialog.tsx`: review, selective apply, undo
9. **Wire into ProjectDetail** — Chat button, panel integration, mobile overlay
10. **Model selection** — model picker in panel header, per-session override
11. **Codebase analysis** — analysis mode in cliEngineService, AnalysisCard component, cache
12. **Import assessment** — auto-trigger analysis on import, populate canvas
13. **Chat history** — session list, summary generation, transcript viewer
14. **Testing** — canvas operations, extraction parsing, Apply/Undo, edge cases
15. **Test on active project** — end-to-end: discuss features → populate canvas → review → apply → verify tasks created correctly

---

_Last updated: 2026-03-30_
