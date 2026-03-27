# Phase 6a: Cost Tracking & Analytics

_Depends on: Backend Gateway (complete), Pipeline runs with token tracking (complete)._
_Supersedes the cost-related sections of the original phase-6-calendar-costs.md._
_Wireframe reference: https://crisp-anchor-7cj4.here.now/_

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

**Response envelope** (verified live 2026-03-27):

The RPC returns data in `frame.payload` (NOT `frame.result`). The payload shape is:
```json
{
  "ts": 1774585054112,
  "path": "(multiple)",
  "count": 81,
  "defaults": {
    "modelProvider": "anthropic",
    "model": "claude-sonnet-4-6",
    "contextTokens": 1000000
  },
  "sessions": [ ... ]
}
```

**`defaults` object:** Sessions that don't specify a model/provider inherit from `defaults`. The cost service MUST fall back to `defaults.model` and `defaults.modelProvider` for any session missing those fields.

**Individual session shape:**
```json
{
  "key": "agent:main:dept-engineering:proj-xxx:task-yyy:run-1",
  "kind": "direct",
  "label": "🔨 Project scaffolding...",
  "displayName": "🔨 Project scaffolding...",
  "model": "claude-sonnet-4-6",
  "modelProvider": "anthropic",
  "inputTokens": 8,
  "outputTokens": 1515,
  "totalTokens": 17579,
  "totalTokensFresh": true,
  "estimatedCostUsd": 0.07470489500000001,
  "status": "done",
  "startedAt": 1774563802773,
  "endedAt": 1774563961213,
  "runtimeMs": 158440,
  "contextTokens": 1000000,
  "sessionId": "f3009a04-af78-4b0f-8d90-32c9c643e43f"
}
```

81 sessions currently. Session keys encode agent, department, project, task, and run number — parseable for grouping into sub-agent breakdowns.

**Cost field:** Use `estimatedCostUsd` as the **authoritative cost** for all gateway sessions. Do NOT recalculate from input/output tokens × pricing — the gateway's estimate includes cache-aware pricing (cacheRead/cacheWrite rates) which a simple recalculation would miss. The `totalTokens` field is larger than `inputTokens + outputTokens` because it includes context/cache tokens.

**Token field edge case:** ~5% of sessions (4 out of 81 observed) have only `totalTokens` without `inputTokens`/`outputTokens` breakdown. The UI must handle this gracefully — show `totalTokens` with a "breakdown unavailable" note, and use `estimatedCostUsd` for cost (always present).

**Session key parsing — complete taxonomy (verified live):**

| Pattern | Category | Display Name | Example |
|---------|----------|-------------|---------|
| `agent:main:<uuid>` | Direct chat | Dex — Direct | `agent:main:d75a6663-...` |
| `agent:main:dept-<dept>:proj-<id>:task-<id>:run-<N>` | Department work | Dex > Engineering | `agent:main:dept-engineering:proj-xxx:task-yyy:run-1` |
| `agent:main:dept-<dept>:proj-<id>:task-<id>` | Department work (legacy, no run suffix) | Dex > Product | `agent:main:dept-product:proj-xxx:task-yyy` |
| `agent:main:ideas-lab:<uuid>` | Ideas Lab | Dex — Ideas Lab | `agent:main:ideas-lab:83842825-...` |
| `agent:main:concept:<ts>:<id>` | Ideas Lab concept | Dex — Ideas Lab | `agent:main:concept:1772361184749-...` |
| `agent:orchestrator:concept:<ts>:orchestrator` | Orchestrator agent | Orchestrator | `agent:orchestrator:concept:1772780471337-...` |
| `agent:main:openresponses:<uuid>` | API call | Dex — API (OpenResponses) | `agent:main:openresponses:0a065792-...` |
| `agent:main:openai:<uuid>` | API call | Dex — API (OpenAI-compat) | `agent:main:openai:59471b95-...` |
| `agent:main:mission-control:<uuid>` | Mission Control internal | Dex — Mission Control | `agent:main:mission-control:30e21aa2-...` |
| `agent:main:telegram:direct:<id>` | Telegram DM | Dex — Telegram | `agent:main:telegram:direct:6869966788` |
| `agent:main:telegram:slash:<id>` | Telegram slash | Dex — Telegram | `agent:main:telegram:slash:6869966788` |
| `agent:main:cron:<uuid>` | Cron/heartbeat | Dex — Cron | `agent:main:cron:798eb5e7-...` |
| `agent:main:main` | Main fallback | Dex — Main | `agent:main:main` |
| `agent:main:test-session-123` | Test | Dex — Test | `agent:main:test-session-123` |

**Recommended parser grouping for agent breakdown:**

```
parseSessionKey(key) → { agent, category, department?, projectId?, taskId?, runNumber? }
```

Categories:
- **Department work** → key contains `dept-` → extract dept name, project ID, task ID, run number
- **Direct chat** → `agent:main:<uuid>` (bare UUID after `agent:main:`)
- **Ideas Lab** → key contains `ideas-lab:` or `concept:`
- **API calls** → key contains `openresponses:` or `openai:`
- **Telegram** → key contains `telegram:`
- **System** → key contains `cron:`, `mission-control:`, or is `agent:main:main` or `test-`
- **Orchestrator** → key starts with `agent:orchestrator:`
- **Unknown** → anything else (future-proof fallback)

For the Agent breakdown UI, group into top-level agents (`Dex (main)`, `Orchestrator`) then sub-categories within each.

**Important fix needed:** `gatewayWsUtil.js` currently resolves `frame.result`, but these RPCs return data in `frame.payload`. Must read both — see §6.2.

### 2.2 OC Gateway — `usage.status` WS RPC (ANTHROPIC LIMITS)

Returns Anthropic provider usage windows. The endpoint calls `api.anthropic.com/api/oauth/usage` using the stored OAuth token. Also returns in `frame.payload` (not `frame.result`).

**Response shape (when working):**
```json
{
  "updatedAt": 1774585083444,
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

**Response shape (current — 403 state):**
```json
{
  "updatedAt": 1774585083444,
  "providers": [{
    "provider": "anthropic",
    "displayName": "Claude",
    "windows": [],
    "error": "HTTP 403: OAuth token does not meet scope requirement user:profile"
  }]
}
```

**Detection logic:** Usage limits are available when `providers[0].windows.length > 0`. When `windows` is empty (regardless of whether an `error` field is present), treat as unavailable and hide the limits panel.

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

**Graceful degradation:** If `usage.status` returns 403 or empty windows, the gateway status bar and Overview tab omit the limits panels entirely — no error states, just invisible. Once the token is upgraded, they appear automatically.

### 2.3 PS Internal DB (PROJECT-LEVEL)

Already tracking in `task_run_attempts`:
- `model_used`, `tokens_input`, `tokens_output`, `cost_usd`, `started_at`, `completed_at`
- Linked to tasks → projects → departments → stages

Already tracking in `pipeline_runs`:
- `total_cost_usd` per pipeline run

Already tracking in `task_deliverables`:
- Cumulative `tokens_input`, `tokens_output`, `cost_usd` per deliverable

Model pricing dynamically read from `~/.openclaw/openclaw.json` providers config — NOT hardcoded. Current models:
- `claude-sonnet-4-6`: $3 / $15 per Mtok (input/output)
- `claude-opus-4-6`: $15 / $75 per Mtok
- `claude-haiku-4-5`: $0.80 / $4 per Mtok
- `MiniMax-M2.5`: $0.30 / $1.20 per Mtok

**Note:** Session data uses **short model names** (e.g., `claude-sonnet-4-6`), which match the `id` field in `openclaw.json` provider model entries. Pricing lookup must search by `model.id` within each provider's models array — not by provider-prefixed names.

Any new model added to OC config is automatically picked up — no code changes needed. Reuse `orchestratorService.getModelPricing()` which already implements this lookup.

---

## 3. Gateway Status Bar Enhancement (Persistent, All Pages)

The existing "Connected to gateway" bar gets Anthropic usage meters appended. This is always visible on every page.

### Layout:
```
✅ Connected to gateway  │  $4.23 today  │  ⏱ Session 0% (resets 4pm)  │  📊 Week 26% (resets Apr 1)  │  Sonnet 7% (resets Apr 2)
```

**Components (left to right):**
1. **Gateway status** — existing (green dot + "Connected to gateway")
2. **Daily spend** — `$X.XX today` — sum of `estimatedCostUsd` from sessions active today (from `sessions.list`)
3. **Session window** — `Session X% (resets Xpm)` — current 5-hour window usage + reset time (from `usage.status`)
4. **Week all models** — `Week X% (resets DATE)` — weekly usage all models + reset date
5. **Week Sonnet** — `Sonnet X% (resets DATE)` — weekly Sonnet-specific usage
6. **Week Opus** — `Opus X%` — if Opus window data is available (may not have reset time)

**Daily spend calculation:** Sum `estimatedCostUsd` for all sessions where `startedAt` falls on today (in AEST timezone). For running sessions (`status: "running"` with no `endedAt`), include their current `estimatedCostUsd` — it updates live on the gateway side.

**Conditional display:**
- Items 3-6 only shown if `usage.status` returns data with non-empty `windows` (not 403)
- If 403/empty: only show item 2 (daily spend from sessions.list — always available)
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

**Must match the wireframe at https://crisp-anchor-7cj4.here.now/ — use it as the definitive layout reference. The ASCII diagrams below describe content/logic; the wireframe defines visual layout and hierarchy.**

### 4.1 Tab: Overview

#### Header Stats Row (5 glassmorphism cards, horizontal):

```
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│  Month to Date  │ │  Daily Average  │ │   Projected     │ │    Budget       │ │  Token Usage    │
│    $47.23       │ │    $1.75        │ │   Monthly       │ │   Remaining     │ │   Summary       │
│  ████████░░ 63% │ │  ▼ 12% vs last  │ │    $52.50       │ │    $27.77       │ │  2.4M in        │
│  of $75 budget  │ │     week        │ │  (on track)     │ │  ████████░░     │ │  18.1M out      │
└─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘ └─────────────────┘
```

- **Month to Date** — total spend this calendar month, progress bar vs budget, % used
- **Daily Average** — average daily spend, week-over-week % change (green arrow down = good, red arrow up = bad)
- **Projected Monthly** — daily avg × days in month, status label: "on track" / "over budget" / "under budget"
- **Budget Remaining** — budget cap minus MTD spend, progress bar, accent-red glow if <20%
- **Token Usage Summary** — total input tokens, total output tokens for the month

**Empty state (no budget set):** Budget Remaining card shows "No budget set" with a "Set budget →" link to Budget tab. Projected Monthly status shows spend projection without on-track/over-budget labels.

**Empty state (no sessions):** All cards show $0.00 / 0 tokens with "No usage data yet" subtitle. Charts show centered empty state message.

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
- Reset countdown: "Resets in 3h 42m" or exact date/time in user's timezone (AEST)
- Stale indicator: pulse if last poll >5 min old
- Hidden entirely if usage.status returns 403 or empty windows array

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
- Budget line: horizontal dashed line at monthly budget ÷ days in month (hidden if no budget set)
- Hover tooltip: exact $ per model for that day
- Source: aggregate `sessions.list` by date + model

**Daily aggregation rule:** Group sessions by the AEST calendar date of their `startedAt` timestamp. For completed sessions, use `startedAt` date (not `endedAt`). For running sessions (`status: "running"`), use `startedAt` date — their cost accumulates on the day they began.

**Timezone: All date grouping and display must use AEST (Australia/Brisbane, UTC+10). `startedAt` is a Unix ms timestamp — convert to AEST before extracting the date.**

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

**Edge case:** If fewer than 7 days of data exist, show "Not enough data for comparison" instead of a misleading 0% delta. Requires at least 7 days of session history to render.

#### Cost by Model (table):

```
┌────────────────────────────────────────────────────────────────┐
│  Cost by Model                                                 │
│                                                                │
│  Model          Sessions  Tokens    Cost       %               │
│  ────────────   ────────  ──────    ────       ──              │
│  Sonnet 4.6    45        1.2M      $18.00     62%             │
│  Opus 4.6      12        890K      $9.50      33%             │
│  Haiku 4.5     8         210K      $0.84      3%              │
│  MiniMax M2.5  3         65K       $0.08      1%              │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

- Dynamic: reads all models from session data (not config — handles deprecated models still appearing in history)
- Sortable table columns
- If a model appears in sessions but not in `openclaw.json`, display it with cost from `estimatedCostUsd` (no recalculation needed)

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
│    ├─ Ops                                  $0.50   ░          │
│    ├─ Ideas Lab                            $0.30   ░          │
│    ├─ API calls                            $0.10   ░          │
│    ├─ Telegram                             $0.05   ░          │
│    └─ System (cron, internal)              $0.05   ░          │
│                                                                │
│  ▶ Orchestrator                            $0.12   ░          │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

- Expandable: click agent → shows sub-agent/category breakdown (parsed from session keys per §2.1 taxonomy)
- Each row: category name, cost, proportion bar, session count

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

**Empty state (no budget set):** Show "Set a monthly budget to see runway projections" with link to Budget tab. Do not render the progress bar or days remaining.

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
│  Showing 1-50 of 81   [← Prev]  [Next →]                                       │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- Parse session key for agent/department/project/task using §2.1 taxonomy
- Filter by: model, agent category, date range, project, status
- Search by session label
- Expandable: click row → full detail (session key, token breakdown, cost calculation, link to PS task if applicable)
- Sessions without `inputTokens`/`outputTokens`: show `totalTokens` in the Tokens column, show "N/A" for input/output in expanded detail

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
- `fetchAllSessions()` — `sessions.list` via WS RPC → returns `{ defaults, sessions }` from `frame.payload`
- `fetchUsageLimits()` — `usage.status` via WS RPC → returns `{ providers }` from `frame.payload`, returns null on 403/empty windows
- In-memory cache: 60s TTL for sessions, 120s for limits

**Session key parser:**
- `parseSessionKey(key)` → `{ agent, category, department?, projectId?, taskId?, runNumber? }`
- Must handle all patterns from §2.1 taxonomy table
- Unknown patterns → `category: 'unknown'` (future-proof)

**Aggregation:**
- `getOverviewStats(sessions, defaults)` → MTD, daily avg, projected, budget remaining, token summary
- `getDailyTrend(sessions, days)` → grouped by AEST date + model (use `startedAt` for date assignment)
- `getWeekOverWeek(sessions)` → this week vs last week, per-model delta; returns null if <7 days of data
- `getModelBreakdown(sessions, defaults)` → per-model stats (dynamic — reads all models from data, falls back to defaults.model for sessions without explicit model)
- `getAgentBreakdown(sessions)` → per-agent + sub-category tree (parsed from session keys per §2.1)
- `getBudgetRunway(budget, sessions)` → days remaining, daily budget, on-track status; returns null if no budget set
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
2. New `costService.js` with session fetching, caching, session key parser, all aggregation functions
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

- Model list: read from `sessions.list` data (whatever models appear in sessions — handles deprecated models still in history)
- Model pricing: read from `~/.openclaw/openclaw.json` providers config via `orchestratorService.getModelPricing()` — already implemented
- Model name matching: session data uses short names (`claude-sonnet-4-6`) which match `model.id` in the config — no provider prefix needed for lookup
- Chart colours: auto-assigned from a palette based on model name hash (not hardcoded per model)
- New model added to OC → automatically appears in all charts, tables, breakdowns
- Model removed from OC config but still in session history → still displays, cost from `estimatedCostUsd` (no recalculation needed)
- No `if (model === 'claude-sonnet')` anywhere — all logic is model-agnostic

---

## 12. Edge Cases & Defensive Rules

### 12.1 Cost Authority
- **Always use `estimatedCostUsd` from session data as the authoritative cost.** Do not recalculate from token counts × pricing. The gateway's estimate is cache-aware (accounts for cacheRead/cacheWrite rates) — recalculation from raw input/output tokens would produce a less accurate number.

### 12.2 Token Fields
- ~5% of sessions have only `totalTokens` (no `inputTokens`/`outputTokens`). Always check for field presence.
- `totalTokens > inputTokens + outputTokens` is normal — the difference is context/cache tokens.

### 12.3 Timezone
- All date grouping (daily trend, daily spend, week boundaries) must use **AEST (Australia/Brisbane, UTC+10)**.
- `startedAt` and `endedAt` are Unix ms timestamps — convert to AEST before extracting calendar dates.

### 12.4 Running Sessions
- Running sessions have `status: "running"`, no `endedAt`, and their `estimatedCostUsd` grows over time.
- Long direct chat sessions can exceed $100+.
- For daily aggregation: assign to the `startedAt` date (AEST).
- For "today" calculations in the status bar: include running sessions whose `startedAt` falls on today.

### 12.5 Empty States
- **Zero sessions:** All cards show $0.00 / 0 tokens. Charts show "No usage data yet" centered message.
- **No budget configured:** Budget Remaining card, Budget Runway panel, and budget line on daily chart all gracefully hidden or show "Set budget →" link.
- **<7 days of data:** Week-over-week comparison shows "Not enough data for comparison" instead of misleading 0%.
- **No matching sessions after filter:** Sessions tab shows "No sessions match your filters" empty state.

### 12.6 Session Defaults
- The `sessions.list` response includes a `defaults` object. Sessions missing `model` or `modelProvider` fields inherit from `defaults`. Always merge defaults before processing.

---

## 13. Out of Scope (deferred)

- Calendar page and scheduling (Phase 6b)
- Dashboard widgets (Phase 6c)
- Notification system for budget alerts
- Cost allocation / chargeback between projects
- CSV/PDF export of cost reports
