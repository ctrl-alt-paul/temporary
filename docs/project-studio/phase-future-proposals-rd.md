# Future Phase: Proposals, R&D & Autonomous Orchestration

_Designed for, not built until Backend Gateway + Phase 6 are stable. This doc captures the vision and data model so earlier phases can design for it without building it._

---

## 1. What This Phase Delivers

1. **Proposals system** — system-generated project/feature suggestions with CEO review flow
2. **R&D agent jobs** — automated scanning of Reddit, X, Discord, HN for market intelligence
3. **Autonomous orchestration** — Dex manages multi-project work queues with priority scoring
4. **Competitor watch** — monitor known competitors for changes
5. **Existing project improvement scans** — periodic analysis of active projects for enhancement opportunities

---

## 2. Proposals

### 2.1 What Proposals Are

Proposals sit between "raw intelligence" and "Ideas Lab." They're structured, system-generated suggestions that need CEO review before becoming ideas or projects.

Sources: R&D scans, Dex's own analysis, competitor monitoring, project improvement scans.

### 2.2 DB Table: `proposals`

```sql
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL,              -- 'new_project' | 'feature_add' | 'improvement' | 'market_gap'
  status TEXT DEFAULT 'pending',   -- pending | approved | rejected | shelved | merged
  source TEXT,                     -- 'rd_reddit' | 'rd_x' | 'rd_discord' | 'rd_hn' | 'dex_analysis' | 'market_scan' | 'competitor_watch' | 'project_improvement'
  signal_strength TEXT,            -- weak | moderate | strong
  summary TEXT NOT NULL,           -- 2-3 sentence overview
  detail_json TEXT,                -- structured: { evidence, links, market_analysis, effort_estimate, competitive_landscape, target_users, risks }
  target_project_id TEXT,          -- for feature_add/improvement: which existing project
  target_idea_id TEXT,             -- if merged into an existing idea
  merged_from_ids TEXT,            -- JSON array of proposal IDs this was merged from
  recommendation TEXT,             -- Dex's recommendation: explore | build | watch | skip
  recommendation_rationale TEXT,   -- why Dex recommends this
  estimated_effort TEXT,           -- small | medium | large | unknown
  estimated_cost_usd REAL,        -- rough cost estimate based on historical data
  ceo_notes TEXT,
  work_queue_id TEXT,              -- which R&D job created this
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  FOREIGN KEY (target_project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
CREATE INDEX IF NOT EXISTS idx_proposals_type ON proposals(type);
CREATE INDEX IF NOT EXISTS idx_proposals_source ON proposals(source);
```

### 2.3 Proposals Page (`/proposals`)

**Filtered tabs:** Pending | Approved | Rejected | Shelved | All

**Each proposal card:**
- Title
- Type badge (new_project / feature_add / improvement / market_gap)
- Source badge with icon (Reddit, X, Discord, HN, Dex, Competitor)
- Signal strength indicator (weak: ○○○, moderate: ●●○, strong: ●●●)
- Dex's recommendation badge (explore / build / watch / skip)
- Summary preview (2-3 lines)
- Estimated effort pill
- Created date

**Click → detail view:**
- Full evidence with links (clickable)
- Market analysis section
- Effort estimate with rationale
- Competitive landscape (who else is doing this, what's the gap)
- Target users
- Risks
- If type is `feature_add` or `improvement`: link to target project
- If merged: show original proposals that were combined

**CEO actions:**
- **Approve → Ideas Lab** — creates idea with pre-populated canvas:
  - `problem` section from proposal summary
  - `users` section from target_users
  - `features` section from detail_json features
  - `risks` section from detail_json risks
  - `questions` section auto-populated with "validate market size", "validate user willingness to pay"
- **Approve → Brief** — fast-track for strong-signal, well-defined proposals. Creates brief directly from proposal data. Skips Ideas Lab exploration.
- **Reject** — status → rejected. CEO adds reason (optional). Archived.
- **Shelve** — status → shelved. Revisit later. Can be unshelved.
- **Merge** — combine with another pending proposal or existing idea. CEO selects target. Merged proposal's evidence appended to target.

### 2.4 Smart Merge (Pre-CEO)

When R&D scans produce results, Dex pre-merges similar proposals before CEO sees them:

```
R&D Reddit scan → finds 7 posts about "CDR bill tracking"
R&D X scan → finds 3 threads about "open banking bill manager"

Dex merges into 1 proposal:
  title: "CDR/Open Banking Bill Tracker"
  signal_strength: strong (10 signals across 2 platforms)
  evidence: links to all 10 sources
  merged_from_ids: [original 10 proposal drafts]
```

CEO sees: "1 proposal: CDR/Open Banking Bill Tracker (10 signals, strong)" — not 10 separate proposals.

Merge criteria: semantic similarity (same problem space), overlapping keywords, same target users. Dex does this via a synthesis prompt — one LLM call to cluster and merge.

### 2.5 Priority Escalation

If R&D finds something urgent (high signal, time-sensitive):
- `signal_strength: 'strong'`
- Immediate push notification (not daily digest)
- Flagged on Dashboard

Example triggers: "Competitor launched X, 200 comments in 4 hours", "Major API announced that enables new product category", "Viral complaint thread with no solution"

---

## 3. R&D Agent Jobs

### 3.1 R&D Is Not a Department

Departments are project-scoped — they build things within a project pipeline. R&D is cross-project — it discovers opportunities, monitors markets, feeds into Ideas Lab.

R&D runs as system-level work queue jobs. Dex orchestrates them directly through the scheduler. They use the same `gatewayHttpClient` as task execution — just different prompts and response handlers.

### 3.2 Job Types

| Job | Schedule | Prompt Focus | Output | Model | Est. Cost |
|---|---|---|---|---|---|
| Reddit scan | Weekly | Search configured subreddits for pain points, unmet needs, product complaints | Proposals | Sonnet | ~$0.30 |
| X/Twitter scan | Weekly | Search configured queries for trends, complaints, market signals | Proposals | Sonnet | ~$0.30 |
| Discord scan | Weekly | Monitor configured servers for community needs | Proposals | Sonnet | ~$0.30 |
| HN scan | Weekly | "Show HN" + "Ask HN" for product gaps, new tech enabling new products | Proposals | Sonnet | ~$0.20 |
| Market gap analysis | Monthly | Synthesise all R&D data from the month, rank opportunities | Ranked proposal digest | Opus | ~$1.50 |
| Competitor watch | Weekly | Check configured competitor products for changes, launches, pricing | Alert or proposal | Sonnet | ~$0.40 |
| Project improvement scan | Bi-weekly per active project | Analyse project codebase + user feedback for enhancement opportunities | Proposals (type: improvement) | Sonnet | ~$0.50 |

### 3.3 R&D Config (Settings Page)

```json
{
  "rd": {
    "enabled": false,
    "sources": {
      "reddit": {
        "enabled": true,
        "subreddits": ["AusFinance", "SaaS", "startups", "selfhosted", "webdev"],
        "focus": "pain points, unmet needs, product complaints, 'I wish there was...'"
      },
      "x": {
        "enabled": false,
        "queries": ["fintech AU", "open source SaaS", "CDR open banking"],
        "focus": "trends, viral complaints, market signals"
      },
      "discord": {
        "enabled": false,
        "servers": [],
        "focus": "community needs, feature requests, competitor complaints"
      },
      "hn": {
        "enabled": true,
        "focus": "Show HN gaps, Ask HN unmet needs, new enabling technology"
      }
    },
    "competitors": [
      { "name": "Pocketsmith", "url": "https://pocketsmith.com", "focus": "pricing changes, new features, user complaints" },
      { "name": "FrostApp", "url": "https://frostapp.com.au", "focus": "CDR coverage, feature gaps" }
    ],
    "schedule": "weekly",
    "budget_per_scan_usd": 0.50,
    "model": "anthropic/claude-sonnet-4-6",
    "improvement_scan_enabled": true,
    "improvement_scan_schedule": "biweekly"
  }
}
```

### 3.4 R&D Response Handling

R&D scans return structured output. The prompt instructs the agent to output a JSON array of proposal objects:

```json
[
  {
    "title": "CDR Bill Tracker for AU",
    "type": "new_project",
    "signal_strength": "moderate",
    "summary": "47 posts across r/AusFinance asking for...",
    "evidence": [
      { "url": "https://reddit.com/...", "title": "...", "score": 156, "comments": 47 },
      ...
    ],
    "target_users": "Australian consumers managing multiple bills",
    "effort_estimate": "medium",
    "risks": ["CDR API access requires ACCC accreditation", "..."],
    "recommendation": "explore",
    "recommendation_rationale": "Strong signal but regulatory complexity. Worth exploring in Ideas Lab."
  }
]
```

Backend parses this → creates proposal records → runs smart merge → queues for CEO review.

### 3.5 Tool Access for R&D

R&D agents need web access. Options:
- **Brave Search skill** — already installed. Agent can search the web.
- **xurl skill** — for X/Twitter API access.
- **Playwright skill** — for scraping if needed.

These are existing OC skills that the agent can use via tool calls during the R&D session. No new tooling needed.

---

## 4. Autonomous Orchestration

### 4.1 Dex's Decision Loop

At `autonomous` level, the scheduler tick includes:

```
For each scheduler tick:
1. Check work queue for due items (existing)
2. Check for projects with approved plans that have queued tasks:
   - If autonomy = autonomous and budget allows:
   - Auto-queue next task in project pipeline
3. Check for completed R&D scans that produced proposals:
   - Run smart merge
   - Queue notification
4. Check for stale proposals (pending > 7 days):
   - Include in weekly summary to CEO
5. Check for projects with no activity > 14 days:
   - Generate project health alert
```

### 4.2 Multi-Project Priority Scoring

When multiple projects have queued work:

```javascript
function scoreProject(project, queueItem) {
  let score = 0

  // Priority (CEO-set): critical=100, high=75, medium=50, low=25
  score += PRIORITY_SCORES[queueItem.priority] || 50

  // Pipeline momentum: continue running pipelines (+30)
  if (hasRunningPipeline(project.id)) score += 30

  // Cost efficiency: cheaper tasks first when budget tight (+20 if < $0.50)
  if (estimatedCost(queueItem) < 0.50) score += 20

  // Staleness: untouched > 14 days (+10)
  if (daysSinceActivity(project.id) > 14) score += 10

  // Deadline: has deadline set within 7 days (+40)
  if (hasUpcomingDeadline(project.id, 7)) score += 40

  return score
}
```

Transparent, not AI-driven. Scores visible in work queue debug view.

### 4.3 What Dex Can Do at Each Autonomy Level

| Action | Manual | Scheduled | Autonomous |
|---|---|---|---|
| Run CEO-scheduled jobs | ❌ | ✅ | ✅ |
| Run Dex-suggested jobs | ❌ | ❌ | ✅ |
| Auto-queue next pipeline task | ❌ | ❌ | ✅ (within approved plan + budget) |
| Run R&D scans | ❌ | ✅ (if scheduled) | ✅ |
| Generate proposals from R&D | ❌ | ✅ (if scheduled) | ✅ |
| Approve deliverables | ❌ | ❌ | ❌ (always CEO) |
| Create new projects | ❌ | ❌ | ❌ (always CEO) |
| Increase budgets | ❌ | ❌ | ❌ (always CEO) |
| Approve launch/publish | ❌ | ❌ | ❌ (always CEO) |

---

## 5. Edge Cases

| Edge case | Resolution |
|---|---|
| R&D scan returns nothing useful | Record "no proposals" result. Don't notify CEO. |
| 20+ proposals pile up unreviewed | Dex synthesises digest: "Top 3 worth exploring, 12 weak (recommend reject), 5 duplicates (merged)". Push this digest. |
| Proposal approved but similar idea already exists | "Merge" action combines proposal evidence into existing idea's canvas. |
| Competitor launches something relevant to an active project | Proposal type: `improvement`. Target project set. Immediate push if signal is strong. |
| R&D agent hallucinates links/data | Evidence includes real URLs. CEO clicks to verify. Summary warns if agent uncertainty is high. |
| Budget for R&D scans is too low | Agent returns partial results. Proposal notes "scan was budget-limited — consider increasing budget for deeper analysis." |
| Two R&D scans find the same thing | Smart merge combines them. CEO sees one proposal with evidence from both sources. |
| CEO rejects a proposal that keeps re-surfacing | After 3 rejections of similar proposals, auto-shelve future matches. CEO can unshelve. |

---

## 6. Data Model Dependencies

These tables/columns should exist before this phase builds:

**From Backend Gateway phase:**
- `pipeline_runs` table
- `taskRunnerService` with job execution support

**From Phase 6:**
- `work_queue` table (R&D jobs queue here)
- `cost_ledger` table (R&D costs tracked here)
- `schedulerService` (executes R&D jobs on schedule)
- Budget enforcement (R&D respects budget caps)
- Notification system (proposals use push notifications)

**New in this phase:**
- `proposals` table
- Proposals page + review flow
- R&D config in Settings
- R&D response parser (JSON → proposals)
- Smart merge logic
- Proposal → Ideas Lab promotion (pre-populated canvas)
- Proposal → Brief fast-track
- Autonomous decision loop additions to scheduler
- Multi-project priority scoring

---

## 7. Success Criteria

- [ ] R&D Reddit scan produces structured proposals from configured subreddits
- [ ] R&D X scan produces proposals from configured queries
- [ ] R&D HN scan produces proposals
- [ ] Competitor watch detects changes and creates proposals/alerts
- [ ] Smart merge combines similar proposals before CEO review
- [ ] Proposals page shows filtered list with all metadata
- [ ] Proposal detail view shows evidence with clickable links
- [ ] "Approve → Ideas Lab" creates idea with pre-populated canvas
- [ ] "Approve → Brief" creates brief directly from proposal
- [ ] "Merge" combines proposal into existing idea
- [ ] "Reject" archives with reason
- [ ] "Shelve" allows later retrieval
- [ ] Urgent proposals trigger immediate push notification
- [ ] Weekly proposal digest sent to CEO
- [ ] Autonomous mode auto-queues next pipeline task for approved projects
- [ ] Multi-project priority scoring selects highest-value work
- [ ] All R&D costs tracked in cost_ledger
- [ ] R&D budget caps enforced per scan

---

_Last updated: 2026-03-26_
