# Data Model

## New Tables

### proposals

```sql
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('new_product', 'market_gap', 'feature', 'improvement')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'shelved', 'merged')),
  source TEXT NOT NULL,                    -- scan source identifier (e.g., 'open_scan', 'competitive_scan', 'feature_scan', 'manual')
  signal_strength TEXT DEFAULT 'moderate' CHECK (signal_strength IN ('weak', 'moderate', 'strong')),
  summary TEXT NOT NULL,
  evidence_json TEXT,                      -- JSON array of evidence items
  analysis_json TEXT,                      -- JSON: { target_users, existing_solutions, gap, monetisation_angle, risks, suggested_features }
  target_project_id TEXT,                  -- for feature/improvement: links to existing project
  target_idea_id TEXT,                     -- set when approved to Ideas Lab
  recommendation TEXT CHECK (recommendation IN ('explore', 'build', 'watch', 'skip')),
  recommendation_rationale TEXT,
  estimated_effort TEXT CHECK (estimated_effort IN ('small', 'medium', 'large')),
  scan_run_id TEXT,                        -- which scan run produced this
  merged_into_id TEXT,                     -- if merged into another proposal
  merged_from_ids TEXT,                    -- JSON array of proposal IDs merged into this one
  ceo_notes TEXT,
  validation_id TEXT,                      -- links to validation_reports if validated
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  FOREIGN KEY (target_project_id) REFERENCES projects(id) ON DELETE SET NULL,
  FOREIGN KEY (target_idea_id) REFERENCES ideas(id) ON DELETE SET NULL,
  FOREIGN KEY (scan_run_id) REFERENCES scan_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (merged_into_id) REFERENCES proposals(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_proposals_status ON proposals(status);
CREATE INDEX IF NOT EXISTS idx_proposals_type ON proposals(type);
CREATE INDEX IF NOT EXISTS idx_proposals_scan_run ON proposals(scan_run_id);
CREATE INDEX IF NOT EXISTS idx_proposals_target_project ON proposals(target_project_id);
```

### scan_runs

```sql
CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('open', 'competitive', 'feature')),
  depth TEXT NOT NULL DEFAULT 'quick' CHECK (depth IN ('quick', 'deep')),
  config_json TEXT NOT NULL,               -- input config (sectors, competitors, project_id, etc.)
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  proposals_created INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  model_used TEXT,
  result_summary TEXT,                     -- brief text summary of findings
  error TEXT,
  trigger_type TEXT DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'cron', 'auto_escalation')),
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scan_runs_status ON scan_runs(status);
CREATE INDEX IF NOT EXISTS idx_scan_runs_mode ON scan_runs(mode);
```

### scan_profiles

```sql
CREATE TABLE IF NOT EXISTS scan_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('open', 'competitive', 'feature')),
  depth TEXT NOT NULL DEFAULT 'quick' CHECK (depth IN ('quick', 'deep')),
  config_json TEXT NOT NULL,               -- sectors, competitors, project_id, search queries, focus
  schedule TEXT,                            -- cron expression or 'manual'
  budget_cap_usd REAL DEFAULT 0.50,
  enabled INTEGER DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### validation_reports

```sql
CREATE TABLE IF NOT EXISTS validation_reports (
  id TEXT PRIMARY KEY,
  proposal_id TEXT,                        -- nullable (can validate standalone concepts)
  idea_id TEXT,                            -- nullable (can validate from Ideas Lab)
  project_id TEXT,                         -- nullable (market analysis for existing projects)
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  depth TEXT NOT NULL DEFAULT 'standard' CHECK (depth IN ('standard', 'deep')),
  report_json TEXT,                        -- full structured report
  recommendation TEXT CHECK (recommendation IN ('pursue', 'park', 'kill')),
  confidence TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  cost_usd REAL DEFAULT 0,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  model_used TEXT,
  search_queries_used INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (proposal_id) REFERENCES proposals(id) ON DELETE SET NULL,
  FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_validation_reports_proposal ON validation_reports(proposal_id);
CREATE INDEX IF NOT EXISTS idx_validation_reports_idea ON validation_reports(idea_id);
CREATE INDEX IF NOT EXISTS idx_validation_reports_project ON validation_reports(project_id);
```

## New API Routes

### Proposals
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/proposals` | List proposals (filterable: status, type, project_id) |
| GET | `/api/proposals/:id` | Get proposal detail |
| POST | `/api/proposals/:id/approve` | Approve → route to Ideas Lab or Project Chat |
| POST | `/api/proposals/:id/reject` | Reject with reason |
| POST | `/api/proposals/:id/shelve` | Shelve for later |
| POST | `/api/proposals/:id/merge` | Merge into another proposal or idea |
| POST | `/api/proposals/:id/validate` | Trigger validation run |
| DELETE | `/api/proposals/:id` | Soft delete |

### Scan Runs
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/scans` | List scan runs (filterable: mode, status) |
| GET | `/api/scans/:id` | Get scan run detail + linked proposals |
| POST | `/api/scans/run` | Trigger a manual scan (body: mode, depth, config) |
| POST | `/api/scans/:id/cancel` | Cancel a running scan |

### Scan Profiles
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/scan-profiles` | List all profiles |
| POST | `/api/scan-profiles` | Create profile |
| PUT | `/api/scan-profiles/:id` | Update profile |
| DELETE | `/api/scan-profiles/:id` | Delete profile |
| POST | `/api/scan-profiles/:id/run` | Run a specific profile now |

### Validation
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/validations/:id` | Get validation report |
| GET | `/api/validations/project/:projectId` | Get latest validation for a project |
| POST | `/api/validations/run` | Trigger standalone validation (body: description) |
| POST | `/api/validations/project/:projectId` | Trigger project market analysis (body: depth) |
| POST | `/api/validations/proposal/:proposalId` | Trigger proposal validation (body: depth) |
| POST | `/api/validations/idea/:ideaId` | Trigger idea validation (body: depth) |

## Relationship to Existing Tables

- `proposals.target_project_id` → `projects.id` (feature proposals for existing projects)
- `proposals.target_idea_id` → `ideas.id` (set when approved to Ideas Lab)
- `validation_reports.idea_id` → `ideas.id` (validation from Ideas Lab)
- Costs feed into existing cost tracking (Credits page API)

_Created: 2026-04-02_
