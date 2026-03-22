# Implementation Plan — MC → Project Studio

## Current State Assessment

### Mission Control (MC) — What We Have
- **Frontend**: 7,768 lines, React 18 + Vite + Tailwind + Framer Motion + React Query
- **Backend**: 577 lines (server/index.js) — Express proxy, WS relay, memory API, prompts API, app-state
- **Pages**: Dashboard, Activity, Chat, Sessions, Memory, Projects, Prompts, Settings (8 pages)
- **Gateway**: Full OpenClaw WS-RPC integration with device auth, proxy for remote access, reconnect logic
- **Theme**: Dark theme tokens already defined (very close to our neon design system)
- **Chat**: Fully functional — agent/session selection, voice input, TTS, markdown rendering, image attachments, tool call display
- **Tests**: 92 passing (Vitest + Testing Library)
- **Infra**: systemd service, nginx reverse proxy, Tailscale HTTPS

### Old Project Studio (OPS) — What We Can Salvage
- **Backend patterns**: SQLite + migrations, SSE EventBus, structured services (concept, audit, runs, cost, stage plan)
- **Domain model**: BriefContent (13 fields), ConceptNote (14 types), stage engine, budget enforcement
- **Orchestrator**: Response parser (14 sections), playbook (excellent), @STATE metadata injection
- **Governance**: Approval flow, proposal lifecycle, budget gates

## Architecture Decision

**MC is the base. OPS provides backend patterns and domain logic.**

Why:
- MC has working gateway integration that OPS had to rebuild
- MC has working chat that OPS had to reinvent (concept chat ≈ MC chat + orchestrator prompt)
- MC is the app running right now — rename + extend beats rewrite
- OPS backend patterns (SQLite, services, migrations) get ported into MC's server/

## What Changes

### Rename
- Sidebar: "MC" → "PS" (neon-cyan logo box)
- Title: "Mission Control" → "Project Studio"
- Package name update
- No URL/port changes (still 9090)

### Design System Update
- Current tokens are 90% there — mostly need the additional neon colours (magenta, amber, blue) and glow effects
- Add coloured border accents for status indication
- Add neon glow utilities (CSS classes)
- Update Card component with accent border support

### Backend Evolution
- Convert server/index.js to TypeScript (server/index.ts)
- Add SQLite (better-sqlite3) — port OPS pattern
- Add migration runner — port from OPS
- Add service layer: projects, ideas, briefs, tasks, departments, costs
- SSE for real-time updates
- Keep existing: WS proxy, memory API, prompts API, app-state API

## Implementation Phases

### Phase 1: Foundation (Rename + Design System + SQLite)
**Goal**: MC becomes Project Studio with upgraded visuals and database backbone.

1. **Rename MC → Project Studio**
   - Sidebar logo + text
   - Page titles
   - Package name
   - ~30 min work

2. **Design system tokens expansion**
   - Add neon-magenta, neon-green, neon-amber, neon-red, neon-blue, neon-purple tokens
   - Add glow CSS utilities (glow-cyan, glow-pulse, etc.)
   - Add border-accent pattern to Card component
   - Update tailwind.config.js with new tokens
   - ~1-2 hours

3. **SQLite backend**
   - Add better-sqlite3 dependency
   - Port sqlite.ts helper + migration runner from OPS
   - Initial migrations: projects, ideas, canvas_items, briefs, departments, tasks
   - Wire into existing server
   - ~2-3 hours

4. **Convert server to TypeScript**
   - Rename index.js → index.ts
   - Add types, type-check
   - Add tsconfig.server.json
   - ~1-2 hours

**Deliverable**: Project Studio runs, looks upgraded, has SQLite backend ready.

---

### Phase 2: Ideas Lab (The Core Feature)
**Goal**: Fully functional Ideas Lab with canvas extraction.

1. **Ideas Lab page + routing**
   - Add to sidebar nav (💡 Ideas Lab)
   - Split-panel layout: conversation (left) + canvas (right)
   - Mobile: tabbed view (Chat | Canvas)
   - ~2-3 hours

2. **Ideas Lab backend**
   - Port conceptService patterns from OPS (adapted)
   - Endpoints: create idea, list ideas, get idea, send message, get canvas state
   - Store: ideas table, idea_messages table, canvas_items table
   - @STATE injection: build from canvas_items per idea
   - ~3-4 hours

3. **Canvas component**
   - 9 collapsible sections with fill indicators (●●○)
   - Completion percentage
   - Inline editing (click to edit items)
   - Delete items (with undo toast)
   - Neon border flash on new extractions
   - ~3-4 hours

4. **Canvas extraction mechanism**
   - System prompt injection with canvas state
   - Parse `<!--canvas:extract-->` tags from responses
   - Populate canvas_items in DB
   - 📌 markers on chat messages
   - Manual pin fallback (right-click → pin to section)
   - ~3-4 hours

5. **Ideas Lab Dex mode**
   - Mode-specific system prompt (from AGENTS.md protocol)
   - Leverages existing MC chat infrastructure (ChatService.ts pattern)
   - ~1-2 hours

6. **Brief generation**
   - "Generate Brief" button (enabled when 4+ sections filled, no blocking questions)
   - Synthesise canvas → brief format
   - Brief preview panel
   - CEO actions: Approve / Edit / Send Back / Shelve
   - Port BriefContent type from OPS
   - ~2-3 hours

7. **Idea management**
   - Idea list view (before entering an idea)
   - Status badges (Exploring, Draft, Briefed, Approved, Shelved, Killed)
   - Fork, Shelve, Kill actions
   - ~1-2 hours

**Deliverable**: Full Ideas Lab — the most important page — working end to end.

---

### Phase 3: CEO Dashboard + Project Pipeline
**Goal**: CEO command centre showing project status, approvals, and pipeline.

1. **Dashboard redesign**
   - Replace current MC dashboard with CEO dashboard
   - Top row: active projects, pending approvals, monthly spend, active agents
   - Approval queue cards
   - Project cards with stage, status, spend
   - Activity feed
   - Cost widget
   - Move existing gateway health/logs to Settings or System sub-tab
   - ~3-4 hours

2. **Project pipeline view**
   - Per-project detail page
   - Visual stage progression (emoji pipeline)
   - Current stage highlighted with neon glow
   - Completed stages green, future grey
   - ~2-3 hours

3. **Projects list page**
   - Upgrade existing Projects page
   - Show: name, stage badge, status, health, last activity, spend
   - Filters by stage/status
   - ~1-2 hours

**Deliverable**: CEO sees everything at a glance.

---

### Phase 4: Org Chart + Department Config
**Goal**: Visual org structure, department configuration.

1. **Org Chart page**
   - Visual tree: CEO → Dex → Departments
   - Neon connection lines (dashed, like the screenshot)
   - Department cards: icon, name, model, status (active/idle), capabilities
   - Gold border for CEO/CoS, coloured pills for departments
   - Click department → detail panel (playbook, model config, activity)
   - ~3-4 hours

2. **Department configuration**
   - Model selection per department
   - Playbook viewer/editor (port from OPS playbooks page)
   - Token budget per department
   - Store in SQLite
   - ~2-3 hours

**Deliverable**: Visual company structure, configurable departments.

---

### Phase 5: Tasks + Gate System
**Goal**: Cross-project task management with approval gates.

1. **Tasks page**
   - Cross-project Kanban (Queued → In Progress → Review → Done)
   - Filter by project, department, status, priority
   - Task cards: name, project badge, department icon, status, token estimate
   - ~3-4 hours

2. **Gate system**
   - Port stage engine from OPS (adapted to our 6 gates)
   - Approval queue in dashboard
   - Gate deliverables display
   - CEO approve/reject/request changes
   - ~3-4 hours

3. **Department orchestration**
   - Dex assigns tasks to department agents
   - Department runs task via OpenClaw agent
   - Output as proposal → CEO review
   - Port run/proposal pattern from OPS
   - ~4-5 hours

**Deliverable**: Tasks flow through departments with governance.

---

### Phase 6: Calendar + Cost Tracking
**Goal**: Scheduled work visibility and financial controls.

1. **Calendar page**
   - Milestones, cron jobs (port existing MC cron display), deadlines
   - Month/week view
   - ~2-3 hours

2. **Cost tracking**
   - Port budget enforcement from OPS
   - Per-project and per-task token tracking
   - Dashboard cost widget
   - Budget alerts
   - ~3-4 hours

**Deliverable**: Time and money visibility.

---

### Phase 7: Polish + Existing Page Adaptation
**Goal**: Ensure all existing MC pages fit the Project Studio identity.

1. **Chat page** — already works, minimal changes (add "explore in Ideas Lab" shortcut)
2. **Memory page** — already works, add project-scoped search
3. **Sessions page** — keep as-is
4. **Activity page** — enhance with department activity
5. **Settings page** — add department model config, budget settings
6. **Prompts page** — keep as-is (or fold into department playbooks)

---

## Phase Priorities

| Phase | What | Effort | Priority |
|---|---|---|---|
| 1 | Foundation (rename, design, SQLite) | 1 day | 🔴 First |
| 2 | Ideas Lab | 2-3 days | 🔴 First (parallel) |
| 3 | CEO Dashboard + Pipeline | 1-2 days | 🟡 Second |
| 4 | Org Chart + Departments | 1 day | 🟡 Second |
| 5 | Tasks + Gates | 2-3 days | 🟠 Third |
| 6 | Calendar + Costs | 1-2 days | 🟠 Third |
| 7 | Polish existing pages | 1 day | 🟢 Fourth |

**Total estimated**: ~10-14 days of focused work.

## Key Decisions

1. **No separate backend server** — extend MC's existing server/index.js (→ .ts). Single process.
2. **SQLite for all new data** — ideas, projects, briefs, tasks, canvas items, department config, costs.
3. **Existing gateway integration unchanged** — we extend, not replace.
4. **Chat stays in MC Chat page for general use** — Ideas Lab chat is a specialised variant.
5. **Old PS repo stays archived** — we port patterns, not merge codebases.
6. **Flexibility over rigidity** — unlike OPS, stages are not one-directional. Brief can be amended, features added mid-build, stages can loop back.

## Flexibility Fix (OPS Problem)

The #1 issue with OPS: one-directional stages, can't add features mid-build.

Our fix:
- **Brief is living, not locked.** Approved brief is the baseline, but CEO can amend at any time → creates a new brief version + triggers impact review.
- **Canvas stays editable.** Even after brief approval, the Ideas Lab canvas for that project remains accessible. Add items → regenerate brief → diff shows what changed.
- **Tasks can be added at any stage.** CEO or Dex can create tasks in any stage at any time — not just during the "correct" phase.
- **Stage gates are advisory, not walls.** Gates recommend, CEO overrides with rationale when needed (port OPS override pattern).
- **Backward transitions allowed.** CEO can move a project back to a previous stage if direction changes.

This is what makes it feel like a real business — business don't stop when the spec is written.

_Created: 2026-03-22_
