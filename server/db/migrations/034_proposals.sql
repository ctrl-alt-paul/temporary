-- proposals table
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('new_product', 'market_gap', 'feature', 'improvement')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'shelved', 'merged')),
  source TEXT NOT NULL,
  signal_strength TEXT DEFAULT 'moderate' CHECK (signal_strength IN ('weak', 'moderate', 'strong')),
  summary TEXT NOT NULL,
  evidence_json TEXT,
  analysis_json TEXT,
  target_project_id TEXT,
  target_idea_id TEXT,
  recommendation TEXT CHECK (recommendation IN ('explore', 'build', 'watch', 'skip')),
  recommendation_rationale TEXT,
  estimated_effort TEXT CHECK (estimated_effort IN ('small', 'medium', 'large')),
  scan_run_id TEXT,
  merged_into_id TEXT,
  merged_from_ids TEXT,
  ceo_notes TEXT,
  validation_id TEXT,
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

-- scan_runs table
CREATE TABLE IF NOT EXISTS scan_runs (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('open', 'competitive', 'feature')),
  depth TEXT NOT NULL DEFAULT 'quick' CHECK (depth IN ('quick', 'deep')),
  config_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  proposals_created INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  tokens_input INTEGER DEFAULT 0,
  tokens_output INTEGER DEFAULT 0,
  model_used TEXT,
  result_summary TEXT,
  error TEXT,
  trigger_type TEXT DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'cron', 'auto_escalation')),
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scan_runs_status ON scan_runs(status);
CREATE INDEX IF NOT EXISTS idx_scan_runs_mode ON scan_runs(mode);

-- scan_profiles table
CREATE TABLE IF NOT EXISTS scan_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('open', 'competitive', 'feature')),
  depth TEXT NOT NULL DEFAULT 'quick' CHECK (depth IN ('quick', 'deep')),
  config_json TEXT NOT NULL,
  schedule TEXT,
  budget_cap_usd REAL DEFAULT 0.50,
  enabled INTEGER DEFAULT 1,
  last_run_at TEXT,
  next_run_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- validation_reports table
CREATE TABLE IF NOT EXISTS validation_reports (
  id TEXT PRIMARY KEY,
  proposal_id TEXT,
  idea_id TEXT,
  project_id TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  depth TEXT NOT NULL DEFAULT 'standard' CHECK (depth IN ('standard', 'deep')),
  report_json TEXT,
  recommendation TEXT CHECK (recommendation IN ('pursue', 'park', 'kill', 'monetise_now', 'monetise_after', 'pivot', 'open_source', 'shelve')),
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
