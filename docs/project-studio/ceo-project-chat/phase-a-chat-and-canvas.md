# Phase A: Chat Panel + Canvas (Foundation)

_Get the end-to-end loop working: chat with Dex about a project, see decisions on a canvas, apply them as real tasks._

---

## What This Phase Delivers

1. Project Chat page — split-panel (chat left, canvas right), accessible from Project Detail
2. Change Canvas — project-level staging area with sections for proposed tasks, changes, removals, decisions, questions
3. Extraction parser — server-side tag parsing for assistant responses (mirrors `canvasExtractor.js`)
4. System prompt builder — injects project context (brief, tasks, stages, canvas state) per message
5. Apply flow — review dialog, then batch-create/update/remove tasks
6. Replace the "Discuss" button on Project Detail with "Project Chat" link

---

## Architecture — Follow Ideas Lab Pattern

The message flow is identical to `IdeasLab.tsx`. No server-proxied messages.

```
1. CEO types message in browser
2. Browser calls getPromptState() → server returns system prompt with project context
3. Browser prepends system prompt to user message
4. Browser calls ChatService.sendMessage(sessionKey, fullMessage) → gateway direct
5. Browser subscribes to gateway.onEvent() for final/aborted/error
6. On final: browser extracts text from event payload
7. Browser calls POST /api/project-chat/parse-extractions → server parses ps:extract tags
8. Browser applies extractions to canvas via REST (add/update/remove canvas items)
9. Browser stores message in PS DB via POST /api/project-chat/:projectId/messages
10. React Query invalidates → canvas + chat update
```

Key files to reference:
- `src/pages/IdeasLab.tsx` — the template for the entire chat+canvas flow
- `src/services/ChatService.ts` — `sendMessage()`, `getChatHistory()` via gateway
- `src/services/IdeasService.ts` — canvas CRUD, extraction parsing, prompt state API
- `server/services/canvasExtractor.js` — `parseCanvasExtractions()`, `buildIdeasLabSystemPrompt()`
- `src/components/ideas/CanvasPanel.tsx` — reusable canvas UI
- `src/components/chat/ChatInputBar.tsx` — shared input component

---

## DB Migration (029_project_chat.sql)

```sql
-- Project chat canvas — staging area for proposed changes
CREATE TABLE IF NOT EXISTS project_chat_canvas (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  section TEXT NOT NULL,
  content TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Project chat messages — individual messages per project (like idea_messages)
CREATE TABLE IF NOT EXISTS project_chat_messages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  session_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  meta_json TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pchat_canvas_project ON project_chat_canvas(project_id);
CREATE INDEX IF NOT EXISTS idx_pchat_messages_project ON project_chat_messages(project_id);
```

---

## Canvas Sections

| Section key | Label | What goes here |
|-------------|-------|----------------|
| `proposed_tasks` | Proposed Tasks | New tasks to create, grouped by stage |
| `task_changes` | Task Changes | Modifications to existing tasks (merge, split, reprioritise, reassign) |
| `removals` | Removals | Tasks to remove (queued/blocked only — not done or running) |
| `brief_changes` | Brief Changes | Scope/direction changes that affect the project brief |
| `decisions` | Decisions | Architectural or strategic decisions made during chat |
| `questions` | Questions | Open items needing resolution before apply |

---

## Extraction Tag Format

Different tag name from Ideas Lab to avoid collision. Same parsing approach.

```
<!--ps:extract
section: proposed_tasks|task_changes|removals|brief_changes|decisions|questions
action: add|update|remove
content: The extracted content (clear and complete, one item per extraction)
-->
```

For proposed tasks, content is a JSON string:
```json
{
  "title": "Theme system",
  "stage": "build",
  "priority": "high",
  "description": "Full implementation-ready description..."
}
```

Parser: `server/services/projectChatExtractor.js` — same structure as `canvasExtractor.js` with different tag format, different valid sections, and task-aware content parsing.

---

## System Prompt (buildProjectChatPrompt)

Built by `server/services/projectChatService.js`, returned via `GET /api/project-chat/:projectId/prompt-state`.

Includes:
- Project name, stage, status
- Current brief content (if exists) + version
- All tasks: title, status, stage, priority (not full descriptions — token budget)
- Current canvas state (pending items)
- Extraction tag format + rules
- Task Description Standard (descriptions must be implementation-ready, self-contained)
- Which actions are canvas-staged vs not applicable

Does NOT include: full task descriptions, deliverable content, pipeline logs. These are expensive and rarely needed for planning conversations.

---

## Apply Flow

When CEO taps "Review & Apply":

### Review Dialog
- Shows all actionable canvas items grouped by type (new tasks, changes, removals, brief changes)
- Each item has a checkbox (select/deselect for partial apply)
- Decisions and Questions shown as read-only context (not applied as DB changes)
- Must have at least one actionable item selected
- If pipeline is running: show warning "Pipeline is running. Stop the pipeline before applying." Apply button disabled.
- Impact warnings: stage regression noted if adding tasks to an earlier stage

### Apply Execution (single DB transaction)
1. **Proposed Tasks** → create tasks in `tasks` table with stage, priority, description, sort_order
2. **Task Changes** → update existing tasks (title, description, priority, stage, merge/split)
3. **Removals** → delete tasks (only if status is `queued` or `blocked`)
4. **Brief Changes** → stored on canvas for Phase B brief versioning; in Phase A, just recorded as decisions
5. **Stage regression** → if new tasks target a stage before the current project stage, auto-regress `projects.stage`
6. **Clear applied items** from canvas; unselected items remain
7. **React Query invalidation** → project detail, tasks, canvas all refresh

---

## New Files

| File | Purpose | Pattern to follow |
|------|---------|-------------------|
| `src/pages/ProjectChat.tsx` | Split-panel page: chat left, canvas right | `IdeasLab.tsx` |
| `src/services/ProjectChatService.ts` | Canvas CRUD, messages, prompt state, parse extractions, apply | `IdeasService.ts` |
| `src/components/project/ProjectChatCanvas.tsx` | Canvas with project-specific sections | `CanvasPanel.tsx` |
| `src/components/project/ApplyReviewDialog.tsx` | Review + selective apply dialog | New, uses `Modal` |
| `server/services/projectChatService.js` | Canvas CRUD, message storage, prompt builder, apply execution | `ideasService.js` + `canvasExtractor.js` |
| `server/services/projectChatExtractor.js` | Parse `ps:extract` tags from assistant responses | `canvasExtractor.js` |
| `server/db/migrations/029_project_chat.sql` | Canvas + messages tables | Existing migration pattern |

### Modified Files

| File | Change |
|------|--------|
| `server/index.js` | Add `/api/project-chat/*` endpoints (messages, canvas CRUD, prompt-state, parse-extractions, apply) |
| `src/pages/ProjectDetail.tsx` | Replace "Discuss" button with "Project Chat" link to `/projects/:id/chat` |
| `src/App.tsx` | Add route `/projects/:id/chat` → `ProjectChat` |

---

## API Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/project-chat/:projectId` | Get messages + canvas state |
| POST | `/api/project-chat/:projectId/messages` | Store a message (user or assistant) |
| GET | `/api/project-chat/:projectId/prompt-state` | Get system prompt + canvas text for current state |
| POST | `/api/project-chat/parse-extractions` | Parse assistant response, return clean text + extractions |
| POST | `/api/project-chat/:projectId/canvas` | Add canvas item |
| PATCH | `/api/project-chat/:projectId/canvas/:itemId` | Update canvas item |
| DELETE | `/api/project-chat/:projectId/canvas/:itemId` | Delete canvas item |
| POST | `/api/project-chat/:projectId/apply` | Apply selected canvas items (create/update/remove tasks) |

---

## UI Details

### Page Layout (Desktop)
Same split-panel as Ideas Lab: chat 60%, canvas 40%. Back button returns to Project Detail.

Header bar shows: project name, current stage badge, back button. No model picker here (that's in project settings).

### Page Layout (Mobile)
Tabbed: Chat | Canvas (badge count of pending items). Full-screen page with back button. Follows the same `useIsDesktop()` / `mobileTab` pattern as `IdeasLab.tsx`. Phase C adds session switcher and overflow menu to mobile header.

### Chat Panel
- Message bubbles (user right, assistant left) — same styling as Ideas Lab
- "Dex is thinking..." indicator while streaming
- "X items captured to canvas" indicator on assistant messages with extractions
- Right-click to pin text to canvas (same as Ideas Lab)
- `ChatInputBar` component reused
- Draft persistence via `/api/chat-draft/project-chat:{projectId}`

### Canvas Panel
- Reuse `CanvasPanel.tsx` pattern but with project-specific sections
- Flash effect on new extractions
- Inline editing, delete with undo
- "Review & Apply" button at bottom (with count of actionable items)

### Empty State
First visit: "Start a conversation about this project. Dex has context on the brief, tasks, and current progress."

---

## Session Key

`project-chat:{projectId}` — one active gateway session per project for Phase A. Multiple sessions come in Phase C.

---

## Edge Cases (Phase A scope)

| Case | Handling |
|------|----------|
| Pipeline running during Apply | Apply blocked. Warning shown. CEO stops pipeline first. |
| Stage regression | Auto-regress `projects.stage` when applying tasks targeting an earlier stage. |
| Remove done task | Not allowed. Canvas removals only accept `queued` or `blocked` tasks. |
| Malformed extraction tag | Log warning, skip tag, show response without it. Other tags in same message still processed. |
| Empty canvas Apply | "Review & Apply" button disabled when no actionable items on canvas. |
| Gateway disconnected | Chat input disabled. Canvas still viewable (stored in PS DB). |
| Project deleted | CASCADE delete removes canvas + messages. |

---

_Phase A is complete when: CEO can chat with Dex about a project, see proposed changes on the canvas, review them, and apply — creating real tasks in the project._
