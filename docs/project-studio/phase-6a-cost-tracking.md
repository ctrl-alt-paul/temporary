# Phase 6a: Cost Tracking & Analytics

_Depends on: Backend Gateway (complete), Pipeline runs with token tracking (complete)._
_Supersedes the cost-related sections of the original phase-6-calendar-costs.md._

---

## 1. What This Phase Delivers

1. **Dedicated `/costs` page** — tabbed: Overview, Projects, Budget, Sessions
2. **Gateway status bar enhancement** — persistent Anthropic usage meters + daily spend in the "Connected to gateway" bar (visible on every page)
3. **OC gateway usage integration** — session cost data via `sessions.list` WS RPC
4. **Anthropic usage limits** — session window, weekly all-models, weekly Sonnet, weekly Opus (via `usage.status` RPC)
5. **Budget system** — monthly + per-project budget caps with pipeline enforcement
6. **Cost trend visualisations** — daily/weekly charts, model breakdowns, agent/sub-agent breakdowns
7. **All models, not hardcoded** — dynamically reads whatever models are configured in OC

---

## 2. Data Sources

### 2.1 OC Gateway — `sessions.list` WS RPC (PRIMARY)

Every OC session returns:
```json
{
  "key": "agent:main:dept-engineering:proj-xxx:task-yyy:run-1",
  "model": "claude-sonnet-4-6",
  "modelProvider": "anthropic",
  "inputTokens": 18,
  "outputTokens": 22281,
  "totalTokens": 55046,
  "estimatedCostUsd": 0.635,
  "startedAt": 1774562663494,
  "endedAt": 1774562998975,
  "runtimeMs": 335481,
  "status": "done",
  "label": "🔨 Project scaffolding..."
}
```

79 sessions currently, 14 agents. Session keys encode agent, department, project, task, and run number — parseable for grouping into sub-agent breakdowns.

**Sub-agent parsing from session keys:**
- `agent:main:d75a6663...` → Dex (main agent, direct chat)
- `agent:main:dept-engineering:proj-xxx:task-yyy:run-1` → Dex > Engineering sub-agent
- `agent:main:dept-qa:proj-xxx:task-yyy:run-1` → Dex > QA sub-agent
- `agent:main:dept-product:...` → Dex > Product sub-agent
- `agent:harbourmaster:...` → Harbourmaster agent

This gives us: agent → sub-agent (department) → project → task drilldown.

**Important fix needed:** `gatewayWsUtil.js` currently resolves `frame.result`, but these RPCs return data in `frame.payload`. Must read both.

### 2.2 OC Gateway — `usage.status` WS RPC (ANTHROPIC LIMITS)

Returns Anthropic provider usage windows. The endpoint calls `api.anthropic.com/api/oauth/usage` using the stored OAuth token.

**Response shape (when working):**
```json
{
  "providers": [{
    "provider": "anthropic",
    "displayName": "Claude",
    "windows": [
      { "label": "5h", "usedPercent": 0, "resetAt": 1774591200000 },
      { "label": "Week", "usedPercent": 26, "resetAt": 1774850400000 },
      { "label": "Sonnet", "usedPercent": 7, "resetAt": 1774900800000 },
      { "label": "Opus", "usedPercent": 45 }
    ]
  }]
}
```

**Window breakdown (matches Claude `/usage` command):**
- `5h` → Current Session — resets every 5 hours
- `Week` → Current Week (all models) — resets weekly
- `Sonnet` → Current Week (Sonnet only) — resets weekly (different schedule)
- `Opus` → Current Week (Opus only) — if Opus is in use

**Current state:** Returns 403. The token stored in OC's auth profiles is a `setup-token` (`sk-ant-oat01-...`) with no scopes specified. The `usage` endpoint requires `user:profile` scope.

**How to fix (confirmed safe):**
1. Run `claude setup-token` on any machine where Claude Code CLI is installed
2. This time, ensure the token includes `user:profile` scope (the CLI now grants both scopes by default on newer versions)
3. Paste into OC: `openclaw models auth paste-token --provider anthropic`
4. This replaces the existing token in `auth-profiles.json` — same auth mechanism, broader scope
5. Will NOT break model inference — `user:inference` scope is included in the new token

OC already has a web-cookie fallback: if the OAuth token fails with 403 and the env var `CLAUDE_AI_SESSION_KEY` or `CLAUDE_WEB_SESSION_KEY` is set (with a `sk-ant-...` session cookie), it falls back to `claude.ai/api/organizations/{orgId}/usage`. This is a secondary option if re-auth isn't desired.

**Graceful degradation:** If `usage.status` returns 403 or no data, the gateway status bar and Overview tab omit the limits panels entirely — no error states, just invisible. Once the token is upgraded, they appear automatically.

### 2.3 PS Internal DB (PROJECT-LEVEL)

Already tracking in `task_run_attempts`:
- `model_used`, `tokens_input`, `tokens_output`, `cost_usd`, `started_at`, `completed_at`
- Linked to tasks → projects → departments → stages

Already tracking in `pipeline_runs`:
- `total_cost_usd` per pipeline run

Already tracking in `task_deliverables`:
- Cumulative `tokens_input`, `tokens_output`, `cost_usd` per deliverable

Model pricing dynamically read from `~/.openclaw/openclaw.json` providers config — NOT hardcoded. Current models:
- `anthropic/claude-sonnet-4-6`: $3 / $15 per Mtok
- `anthropic/claude-opus-4-6`: $15 / $75 per Mtok
- `anthropic/claude-haiku-4-5`: $0.80 / $4 per Mtok
- `minimax/MiniMax-M2.5`: $0.30 / $1.20 per Mtok

Any new model added to OC config is automatically picked up — no code changes needed.

---

## 3. Gateway Status Bar Enhancement (Persistent, All Pages)

The existing "Connected to gateway" bar gets Anthropic usage meters appended. This is always visible on every page.

### Layout:
```
✅ Connected to gateway  │  $4.23 today  │  ⏱ Session 0% (resets 4pm)  │  📊 Week 26% (resets Apr 1)  │  Sonnet 7% (resets Apr 2)
```

**Components (left to right):**
1. **Gateway status** — existing (green dot + "Connected to gateway")
2. **Daily spend** — `$X.XX today` — sum of `estimatedCostUsd` from sessions started today (from `sessions.list`)
3. **Session window** — `Session X% (resets Xpm)` — current 5-hour window usage + reset time (from `usage.status`)
4. **Week all models** — `Week X% (resets DATE)` — weekly usage all models + reset date
5. **Week Sonnet** — `Sonnet X% (resets DATE)` — weekly Sonnet-specific usage
6. **Week Opus** — `Opus X%` — if Opus window data is available (may not have reset time)

**Conditional display:**
- Items 3-6 only shown if `usage.status` returns data (not 403)
- If 403: only show item 2 (daily spend from sessions.list — always available)
- Compact on mobile: collapse to icons + percentages only

**Visual style:**
- Each meter is a compact pill with a mini progress bar (matching neon accent colours)
- Session: cyan accent
- Week: purple accent
- Sonnet: blue accent
- Opus: amber accent
- Click anywhere → navigates to `/costs`

**Polling:** Refresh every 120s. Manual refresh button (🔄 icon).

---

## 4. `/costs` Page — UI Design

CEO-grade visual: dark glass panels, neon accents, glow effects. Colourful, practical, polished.

### 4.1 Tab: Overview

#### Header Stats Row (5 glassmorphism cards, horizontal):

```
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│  Month to Date  │ │  Daily Average  │ │   Projected     │ │    Budget       │ │  Token Usage    │
│    $47.23       │ │    $1.75        │ │   Monthly       │ │   Remaining     │ │   Summary       │
│  ████████░░ 63% │ │  ▼ 12% vs last  │ │    $52.50       │ │    $52.77       │ │  2.4M in        │
│  of $75 budget  │ │     week        │ │  (on track)     │ │  ████████░░     │ │  18.1M out      │
└─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘
```

- **Month to Date** — total spend this calendar month, progress bar vs budget, % used
- **Daily Average** — average daily spend, week-over-week % change (green arrow down = good, red arrow up = bad)
- **Projected Monthly** — daily avg × days in month, status label: "on track" / "over budget" / "under budget"
- **Budget Remaining** — budget cap minus MTD spend, progress bar, accent-red glow if <20%
- **Token Usage Summary** — total input tokens, total output tokens for the month

#### Anthropic Limits Panel (conditional — only if `usage.status` available):

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Claude Usage Limits                                           🔄 2m ago│
│                                                                         │
│  ⏱ Current Session           ████████████████████████████████░░░  0%   │
│    Resets 4pm (Australia/Brisbane)                                       │
│                                                                         │
│  📊 Current Week (all)       ████████░░░░░░░░░░░░░░░░░░░░░░░░░  26%  │
│    Resets Apr 1, 8pm                                                    │
│                                                                         │
│  🔷 Current Week (Sonnet)    ██░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  7%   │
│    Resets Apr 2, 8am                                                    │
│                                                                         │
│  🟡 Current Week (Opus)      ████████████████░░░░░░░░░░░░░░░░░░  45%  │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

- Full-width progress bars with colour gradients (green→amber→red as % increases)
- Reset countdown: "Resets in 3h 42m" or exact date/time in user's timezone
- Stale indicator: pulse if last poll >5 min old
- Hidden entirely if usage.status returns 403 or no data

#### Daily Cost Trend (bar chart, last 30 days):

```
  $6 ┤
     │           ▓▓
  $4 ┤     ▓▓    ▓▓    ▓▓         ▓▓
     │     ▓▓    ▓▓    ▓▓    ▓▓   ▓▓   ▓▓
  $2 ┤  ░░ ▓▓ ░░ ▓▓ ░░ ▓▓ ░░ ▓▓░░ ▓▓░░ ▓▓
     │  ░░ ▓▓ ░░ ▓▓ ░░ ▓▓ ░░ ▓▓░░ ▓▓░░ ▓▓
  $0 ┤──────────────────────────────────────── budget line ($2.50/day)
     Mar 1                              Mar 27
     
     ░░ Sonnet   ▓▓ Opus   ▒▒ Haiku   ── Budget
```

- Stacked bars: each model gets a distinct colour (from config, not hardcoded)
- Budget line: horizontal dashed line at monthly budget ÷ days in month
- Hover tooltip: exact $ per model for that day
- Source: aggregate `sessions.list` by `startedAt` date + model

#### Week-over-Week Comparison:

```
┌──────────────────────────────────────────┐
│  Week over Week                          │
│                                          │
│  This week    $12.34    ████████████░░   │
│  Last week    $14.02    ██████████████░  │
│                                          │
│  ▼ 12% decrease   ($1.68 saved)         │
│                                          │
│  By model:                               │
│  Sonnet    $8.20 → $7.10   ▼ 13%        │
│  Opus      $5.82 → $5.24   ▼ 10%        │
└──────────────────────────────────────────┘
```

#### Cost by Model (donut chart + table):

```
┌────────────────────────────────────────────────────────────────┐
│  Cost by Model                                                 │
│                                                                │
│      ╭───────╮   Model          Sessions  Tokens    Cost  %   │
│     ╱  ████  ╲   ────────────   ────────  ──────    ────  ──  │
│    │  ██  ██  │  Sonnet 4.6    45        1.2M      $18   62% │
│    │  ██████  │  Opus 4.6      12        890K      $9.50 33% │
│     ╲  ░░░░  ╱   Haiku 4.5    8         210K      $0.84  3% │
│      ╰───────╯   MiniMax M2.5 3         65K       $0.08  1% │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

- Dynamic: reads all models from OC config + session data
- Sortable table columns

#### Cost by Agent & Sub-Agent (tree view + bars):

```
┌────────────────────────────────────────────────────────────────┐
│  Cost by Agent                                                 │
│                                                                │
│  ▼ Dex (main)                              $28.50  ████████   │
│    ├─ Direct chat                          $14.20  ████       │
│    ├─ Engineering                          $8.30   ██░        │
│    ├─ QA                                   $3.50   █          │
│    ├─ Product                              $1.20   ░          │
│    ├─ Design                               $0.80   ░          │
│    └─ Ops                                  $0.50   ░          │
│                                                                │
│  ▶ Harbourmaster                           $0.12   ░          │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

- Expandable: click agent → shows sub-agent breakdown (departments parsed from session keys)
- Each row: agent name, cost, proportion bar, session count

#### Budget Runway:

```
┌────────────────────────────────────────────────────────────────┐
│  Budget Runway                                                 │
│                                                                │
│  At current pace ($1.75/day), budget lasts until:              │
│                                                                │
│  ████████████████████████████████░░░░░░░░░░░░                 │
│  Mar 1                    Mar 27↑          Apr 17 (est)        │
│                        (today)                                  │
│                                                                │
│  Days remaining: 21 days   Daily budget: $2.50                 │
│  Status: ✅ On track (30% headroom)                            │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 4.2 Tab: Projects

Per-project cost tracking from PS internal DB.

**Project cost table:**
```
┌──────────────────────────────────────────────────────────────────────────┐
│  Project              Stage     Tasks  Attempts  Tokens     Cost  Budget│
│  ─────────────────    ────────  ─────  ────────  ──────     ────  ──────│
│  ▼ Gloworm Test 3    maintain  7      7         203K       $1.50  —    │
│    ├─ Product         spec      1      1         6.3K       $0.09      │
│    ├─ Design          design    1      1         6.2K       $0.09      │
│    ├─ Engineering     build     3      3         62K        $0.94      │
│    ├─ QA              test      1      1         23K        $0.35      │
│    └─ Ops             launch    1      1         1.5K       $0.02      │
│                                                                         │
│  ▶ Gloworm 2         maintain  7      10        178K       $1.52  —   │
│  ▶ Gloworm           maintain  7      7         195K       $1.44  —   │
│                                                                         │
│  Total                         21     24        576K       $4.46       │
└──────────────────────────────────────────────────────────────────────────┘
```

- Expandable rows → department → individual task costs with attempt history
- Pipeline run cost subtotals
- Budget column if per-project budget set
- Click project name → navigate to project detail

**Cost by Stage** (horizontal stacked bar):
- spec → design → build → test → launch
- Shows where the money goes across all projects

### 4.3 Tab: Budget

Budget configuration. This is where all budget settings live.

**Global Monthly Budget:**
- Set monthly budget cap ($)
- Progress bar: spent / budget
- Projected overshoot warning
- Toggle: "Pause all pipelines when budget exceeded"

**Per-Project Budgets:**
- Table of all active projects with optional budget cap
- Set/edit budget per project inline
- Toggle per project: "Pause pipeline on budget exceed"

**Alert Thresholds:**
- Warning threshold (default 80%)
- Critical threshold (default 95%)
- Visual: banner on Overview tab when hit

### 4.4 Tab: Sessions

Raw session data from OC gateway — full audit trail.

**Session table** (paginated, sortable, filterable):
```
┌─────────────────────────────────────────────────────────────────────────────────┐
│  ● Filter: [All models ▾]  [All agents ▾]  [Last 7 days ▾]  [Search...]       │
│                                                                                  │
│  Session                          Agent      Model    Tokens    Cost   Duration  │
│  ─────────────────────────────    ────────   ──────   ──────    ────   ────────  │
│  🔨 Project scaffolding...       Eng        Sonnet   55K       $0.64  5m 28s    │
│  🧪 Full QA pass...             QA         Sonnet   49K       $0.75  7m 46s    │
│  📐 Write product spec           Product    Sonnet   10K       $0.09  2m 13s    │
│  💬 Direct chat (Paul ↔ Dex)    Main       Opus     188K      $21.6  ongoing   │
│                                                                                  │
│  Showing 1-50 of 79   [← Prev]  [Next →]                                       │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- Parse session key for agent/department/project/task
- Filter by: model, agent, date range, project, status
- Search by session label
- Expandable: click row → full detail (session key, token breakdown, cost calculation, link to PS task if applicable)

---

## 5. DB Changes

### 5.1 New migration: `018_budgets.sql`

```sql
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT,
  monthly_cap_usd REAL,
  warn_threshold REAL DEFAULT 0.8,
  critical_threshold REAL DEFAULT 0.95,
  enforce_pause INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  UNIQUE(scope, project_id)
);

CREATE TABLE IF NOT EXISTS cost_snapshots (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL,
  period_start TEXT NOT NULL,
  model TEXT,
  agent TEXT,
  project_id TEXT,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  session_count INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(period, period_start, model, agent, project_id)
);
```

---

## 6. Backend Services

### 6.1 `costService.js` (new)

**Gateway data:**
- `fetchAllSessions()` — `sessions.list` via WS RPC
- `fetchUsageLimits()` — `usage.status` via WS RPC, returns null on 403
- In-memory cache: 60s TTL for sessions, 120s for limits

**Aggregation:**
- `getOverviewStats(sessions)` → MTD, daily avg, projected, budget remaining, token summary
- `getDailyTrend(sessions, days)` → grouped by date + model
- `getWeekOverWeek(sessions)` → this week vs last week, per-model delta
- `getModelBreakdown(sessions)` → per-model stats (dynamic — reads all models from data)
- `getAgentBreakdown(sessions)` → per-agent + sub-agent tree (parsed from session keys)
- `getBudgetRunway(budget, sessions)` → days remaining, daily budget, on-track status
- `getProjectCosts()` → from PS DB `task_run_attempts` + `task_deliverables`

**Budget:**
- `checkBudget(projectId)` → `{ allowed, reason, spent, cap }`
- `getBudgets()` / `setBudget()` / `deleteBudget()` — CRUD for budgets table

### 6.2 `gatewayWsUtil.js` (fix)

```js
// Fix: read payload when result is undefined (sessions.list, usage.status, etc.)
if (frame.ok) {
  resolve(frame.result !== undefined ? frame.result : frame.payload)
}
```

### 6.3 `taskRunnerService.js` (enhancement)

Before `runPipeline()`:
```js
const budget = checkBudget(projectId)
if (!budget.allowed) throw new Error(`Budget exceeded: ${budget.reason}`)
```

---

## 7. API Endpoints

```
GET  /api/costs/overview              → header stats + limits + budget status
GET  /api/costs/daily?days=30         → daily cost array by model
GET  /api/costs/weekly-comparison     → this week vs last week
GET  /api/costs/models                → per-model breakdown
GET  /api/costs/agents                → per-agent + sub-agent tree
GET  /api/costs/sessions?limit=50&offset=0&model=&agent=&from=&to=
GET  /api/costs/limits                → Anthropic usage limits (or null)
GET  /api/costs/projects              → per-project cost summary
GET  /api/costs/projects/:id          → detailed project breakdown
GET  /api/costs/budget-runway         → runway calculation

GET  /api/budgets                     → all budgets
PUT  /api/budgets/global              → set global monthly budget
PUT  /api/budgets/project/:id         → set per-project budget
DELETE /api/budgets/project/:id       → remove per-project budget
```

---

## 8. Frontend Components

### New page: `src/pages/Costs.tsx`
Tab container with 4 tabs, each a section component:
- `CostsOverview.tsx` — header stats, limits panel, daily chart, model/agent breakdowns, week comparison, runway
- `CostsProjects.tsx` — project cost table with expandable rows
- `CostsBudget.tsx` — budget config, thresholds, enforcement toggles
- `CostsSessions.tsx` — paginated session table with filters

### Gateway status bar: `GatewayUsageBar.tsx` (new)
- Renders inline with existing gateway status indicator
- Polls `usage.status` + aggregates daily spend from `sessions.list`
- Conditional: shows what's available, hides what's not

### Shared components:
- `LimitGauge.tsx` — progress bar with gradient fill (green→amber→red)
- `CostChart.tsx` — daily bar chart (recharts or custom SVG)
- `BudgetBar.tsx` — progress bar with threshold markers
- `StatCard.tsx` — glassmorphism stat card (number, label, progress, delta)
- `CostBadge.tsx` — compact `$X.XX` display

---

## 9. Sidebar Navigation

Add "Costs" to sidebar:
- Icon: `DollarSign` from lucide-react
- Position: after DevOps, before Settings
- Badge: monthly spend (compact), accent-red if over-budget warning

---

## 10. Phasing

### 10.1 Foundation
1. Fix `gatewayWsUtil.js` payload handling
2. New `costService.js` with session fetching, caching, all aggregation functions
3. Migration 018 (budgets + cost_snapshots tables)
4. API endpoints: overview, daily, models, agents, weekly-comparison, budget-runway
5. `/costs` page with Overview tab (all panels + charts)
6. Sidebar nav entry

### 10.2 Gateway Status Bar + Limits
7. `GatewayUsageBar.tsx` component
8. Wire into existing gateway status indicator
9. Anthropic limits conditional display
10. Auto-polling (120s)

### 10.3 Projects + Sessions Tabs
11. Projects tab API + UI
12. Sessions tab API + UI with filters/pagination

### 10.4 Budget System
13. Budget API endpoints + DB operations
14. Budget tab UI
15. Budget enforcement in `taskRunnerService.runPipeline()`
16. Budget warnings on Overview tab + status bar

### 10.5 Polish
17. Cost snapshots background aggregation for fast historical charts
18. Model efficiency scorecard
19. CSV export from Sessions tab
20. Mobile-responsive layout for all tabs

---

## 11. Non-Hardcoded Model Handling

**Critical requirement:** All model references must be dynamic.

- Model list: read from `sessions.list` data (whatever models appear in sessions)
- Model pricing: read from `~/.openclaw/openclaw.json` providers config
- Chart colours: auto-assigned from a palette based on model name hash (not hardcoded per model)
- New model added to OC → automatically appears in all charts, tables, breakdowns
- No `if (model === 'claude-sonnet')` anywhere — all logic is model-agnostic

---

## 12. Out of Scope (deferred)

- Calendar page and scheduling (Phase 6b)
- Dashboard widgets (Phase 6c)
- Notification system for budget alerts
- Cost allocation / chargeback between projects
- CSV/PDF export of cost reports
