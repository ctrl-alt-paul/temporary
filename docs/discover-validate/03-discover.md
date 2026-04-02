# Discover Capability

Finds opportunities through three scan modes. Runs on cron or manual trigger.

## Scan Modes

### 1. Open Scan — "What's out there?"

**Purpose:** Find problems nobody's solving well, emerging needs, market gaps.

**Input:** One or more sectors/niches to explore. Can be broad ("fintech AU") or specific ("arcade cabinet software").

**Process (Quick depth):**
1. Brave Search for: "[sector] pain points", "[sector] 'I wish there was'", "[sector] complaints", "[sector] gaps"
2. Brave Search for: trending discussions on Reddit, HN, forums in that sector
3. LLM synthesis: parse search results → extract problems → assess signal strength → generate proposals

**Process (Deep depth):**
1. All Quick steps
2. Follow-up searches on strongest signals: competitor analysis, pricing research, existing solutions
3. App store / Product Hunt search for existing tools in the space
4. Second LLM pass: cross-reference findings, identify true gaps vs already-solved problems
5. Third LLM pass: score opportunities (market size proxy, effort estimate, monetisation angle)

**Output:** Array of proposals (type: `new_product` or `market_gap`)

**Cron config example:**
```json
{
  "mode": "open",
  "sectors": ["arcade emulation", "hardware-software bridge apps", "personal finance AU", "developer tools"],
  "depth": "quick",
  "schedule": "weekly",
  "max_proposals_per_run": 10,
  "budget_cap_usd": 0.30
}
```

### 2. Competitive Scan — "What's broken about X?"

**Purpose:** Find weaknesses in existing product categories. Where are users unhappy? What features are missing?

**Input:** A product category OR specific competitor names.

**Process (Quick depth):**
1. Brave Search: "[product/category] complaints", "[product] alternatives", "[product] vs", "[product] missing features"
2. Brave Search: "[product] reviews" on Reddit, G2, Capterra, app stores
3. LLM synthesis: extract pain points → map to potential features/products → generate proposals

**Process (Deep depth):**
1. All Quick steps
2. Competitor pricing page analysis (via Brave Search results, not scraping)
3. Feature matrix: what does each competitor offer, what's missing
4. User review deep dive: common themes in negative reviews
5. Second LLM pass: identify the gap that's big enough to fill

**Output:** Array of proposals (type: `new_product`, `market_gap`, or `feature`)

**Note:** If a specific PS project is targeted, `feature` proposals include `target_project_id` and route to Project Chat instead of Ideas Lab.

### 3. Feature Scan — "What should we add to [project]?"

**Purpose:** Find feature opportunities for an existing project based on what competitors offer, what users ask for, and where the market is heading.

**Input:** A PS project ID. The scan reads the project's brief, current features, and tech stack.

**Process (Quick depth):**
1. Extract project's domain and competitors from brief
2. Brave Search: "[competitor] new features", "[domain] feature requests", "[domain] 2026 trends"
3. LLM synthesis: compare found features against project's current state → identify gaps → generate proposals

**Process (Deep depth):**
1. All Quick steps
2. Competitor changelog analysis (what have they shipped recently?)
3. Community feature request threads (Reddit, forums, GitHub issues if OSS competitor)
4. User journey analysis: where do competitors' users struggle?
5. Second LLM pass: prioritise features by impact × effort, considering project's tech stack

**Output:** Array of proposals (type: `feature` or `improvement`, always with `target_project_id`)

**These proposals route to Project Chat, not Ideas Lab.** They're about enhancing something that already exists.

## Scan Execution

### How Scans Run

Scans are jobs executed through the PS backend, not through the OC gateway task runner. They use:

1. **Brave Search API** — web search (already available as OC skill)
2. **LLM calls** — structured analysis prompts via the configured model
3. **Proposal creation** — results parsed and stored in proposals table

Each scan creates a `scan_runs` record for tracking and cost attribution.

### Scan Run Record

| Field | Purpose |
|---|---|
| `id` | Unique scan run ID |
| `mode` | open / competitive / feature |
| `depth` | quick / deep |
| `config_json` | Input config (sectors, competitors, project_id, etc.) |
| `status` | running / completed / failed / cancelled |
| `proposals_created` | Count of proposals generated |
| `cost_usd` | Total cost of this scan run |
| `started_at` | Timestamp |
| `completed_at` | Timestamp |
| `result_summary` | Brief text summary of findings |
| `error` | Error message if failed |

### Triggering

| Trigger | How |
|---|---|
| **Manual** | CEO clicks "Run Scan" from Proposals page or Settings |
| **Cron** | Scheduled via PS settings, runs on configured interval |
| **Auto-escalation** | Quick scan finds strong signal → triggers deep scan automatically (if budget allows) |

### Budget Control

- Each scan config has a `budget_cap_usd`
- Tracks: search API calls + LLM input/output tokens
- If budget exceeded mid-scan: finish current step, skip remaining, note in results
- Monthly budget cap across all scans (configurable in Settings)
- All costs feed into Credits page

## Prompt Design

### Principles
- Structured JSON output (not free-text)
- Evidence-based: every claim must have a source URL
- No hallucinated URLs — only URLs from Brave Search results
- Honest uncertainty: if signal is weak, say so
- Compare against known solutions — don't propose what already exists

### Output Schema (per proposal)
```json
{
  "title": "string",
  "type": "new_product | market_gap | feature | improvement",
  "signal_strength": "weak | moderate | strong",
  "summary": "2-3 sentences",
  "evidence": [
    { "url": "string", "title": "string", "source": "reddit | hn | forum | review | article", "relevance": "string" }
  ],
  "target_users": "string",
  "existing_solutions": ["string"],
  "gap": "What's missing from existing solutions",
  "monetisation_angle": "string or null",
  "risks": ["string"],
  "effort_estimate": "small | medium | large",
  "recommendation": "explore | build | watch | skip",
  "recommendation_rationale": "string"
}
```

## Configuration (Settings Page)

New "Discovery" tab in Settings:

- **Scan profiles** — named configs (e.g., "Weekly Arcade Scan", "Monthly Broad Scan")
- Per profile: mode, sectors/competitors/project, depth, schedule, budget cap
- **Global settings**: monthly budget cap, default model, auto-escalation toggle
- **Enable/disable** individual profiles
- **Run history** — list of past scan runs with status, cost, proposal count

_Created: 2026-04-02_
