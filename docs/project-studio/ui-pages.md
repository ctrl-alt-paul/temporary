# UI Pages & Navigation

## Design Principles
- **Visual clarity**: Paul is a visual operator — use colour, iconography, and spatial layout to convey status at a glance
- **Progressive disclosure**: Show summary first, drill down for detail
- **Action-oriented**: Every page has a clear "what should I do here?" answer
- **Dark theme + neon accents**: Rich, modern, developer-friendly aesthetic
- **Responsive**: Desktop-first but fully functional on mobile/tablet

## Navigation Structure

### Primary Nav (Sidebar)
```
🏠 Dashboard
💡 Ideas Lab
📁 Projects
👥 Org Chart
📋 Tasks
📅 Calendar
💬 Chat
🧠 Memory
⚙️ Settings
```

### Secondary Nav
- Project sub-pages (accessible when inside a project)
- Department views (accessible from Org Chart)

## Page Specifications

### 🏠 Dashboard (CEO Command Centre)
The first thing Paul sees. Everything that needs attention, nothing that doesn't.

**Layout:**
- **Top row**: Key metrics — active projects, pending approvals, monthly spend, active agents
- **Approval queue**: Cards for items awaiting CEO decision (sorted by priority/age)
- **Project cards**: Grid of active projects showing stage, status, progress, spend
- **Activity feed**: Recent department activity across all projects (compact, filterable)
- **Cost widget**: Monthly burn vs. budget (mini chart)

**Colour coding:**
- 🔴 Needs your attention (approvals, alerts, overruns)
- 🟡 In progress (departments working)
- 🟢 On track / completed
- 🔵 Informational

### 💡 Ideas Lab
See [ideas-lab.md](./ideas-lab.md) for full spec.

**Summary**: Split-panel — conversation + canvas. The creative workspace.

### 📁 Projects
**List view**: All projects with stage, status, health, last activity, spend
**Filters**: By stage, status, date, department
**Click into project** → Project Detail Page:

#### Project Detail Page
- **Header**: Project name, stage badge, status, progress bar
- **Brief tab**: The approved brief (read-only after approval)
- **Pipeline tab**: Visual stage progression — which stage is active, what's completed
- **Tasks tab**: Task list for this project, filterable by department/status
- **Activity tab**: Department logs for this project, chronological
- **Deliverables tab**: All department outputs (specs, designs, PRs, test reports)
- **Costs tab**: Budget vs. actual, per-phase breakdown
- **Decisions tab**: All decisions made during this project

### 👥 Org Chart
**Visual layout**: Tree/flow diagram showing CEO → Dex → Departments
**Click department** → Department Detail:
- Playbook summary
- Model configuration
- Active projects assigned
- Recent activity
- Performance stats (tasks completed, avg time, cost efficiency)

**Interactive**: Neon connection lines, glow effects on active departments, dimmed on inactive

### 📋 Tasks
**Cross-project task board** — all tasks from all projects in one view.

**Views**:
- **Board view**: Kanban columns (Queued → In Progress → Review → Done)
- **List view**: Sortable table
- **Filters**: By project, department, status, priority, assignee

**Task card shows**:
- Task name
- Project (colour badge)
- Department (icon)
- Status
- Estimated vs. actual tokens
- Time in current status

### 📅 Calendar
- **Milestones**: Project milestones and deadlines
- **Cron jobs**: Scheduled tasks (memory hygiene, health checks, etc.)
- **Approvals**: When gate approvals were given (historical)
- **Launches**: Release dates
- **View**: Month / Week / Day toggle

### 💬 Chat
General conversation with Dex — not project-specific.
- Daily ops, quick questions, brainstorming
- Existing MC chat functionality, preserved
- Can kick off to Ideas Lab: "Let's explore that idea" → opens Ideas Lab with context

### 🧠 Memory
Existing memory browser — enhanced:
- **Scoped search**: Global / Company / Per-project memory
- **File browser**: Navigate memory layers visually
- **Inline editor**: Edit memory files (existing functionality)
- **Health indicators**: Staleness, size, last updated

### ⚙️ Settings
- **Department configs**: Model selection, token budgets, temperature per department
- **Company settings**: Monthly budget, alert thresholds, default models
- **Gateway**: Connection settings (existing)
- **Appearance**: Theme tweaks (accent colour selection)
- **Playbooks**: Edit department playbooks inline

## Notification System

### In-App Notifications
- Bell icon in top nav bar
- Badge count for unread
- Types:
  - 🔴 Approval required
  - 🟡 Alert (budget warning, blocker)
  - 🟢 Completed (task done, release shipped)
  - 🔵 Info (status update, weekly report)

### Push Notifications (Future)
- Critical approvals and alerts
- Via existing OpenClaw notification channels (Signal, Telegram, etc.)

## Responsive Behaviour

| Breakpoint | Layout |
|---|---|
| Desktop (>1200px) | Sidebar nav + full content area |
| Tablet (768-1200px) | Collapsible sidebar + adjusted grids |
| Mobile (<768px) | Bottom tab nav + stacked layouts + swipe gestures |

_Created: 2026-03-22_
