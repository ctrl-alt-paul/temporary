-- Phase B.3 — dex_monitors
-- Poll-and-trigger layer. Lets Dex watch conditions (time, credits, project
-- completion, task failure) and fire a ledgered action when matched.
-- Turns "work for 2 hours", "when project X finishes run Echo", "if a task
-- fails switch engine" from aspirational into executable.
--
-- Spec: inspired by spec 04 §12 (deferred mid-execution) and Paul's CEO
-- autonomy examples in the scope-gap thread.

CREATE TABLE IF NOT EXISTS dex_monitors (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                       -- 'time_budget' | 'credits_threshold' | 'project_completion' | 'task_failure'
  project_id TEXT REFERENCES projects(id),
  condition_json TEXT NOT NULL,             -- kind-specific shape
  action_json TEXT NOT NULL,                -- { type:'invoke_tool'|'sequence', tool?, input?, steps? }
  fires_on TEXT NOT NULL DEFAULT 'once',    -- 'once' | 'every_match'
  status TEXT NOT NULL DEFAULT 'active',    -- 'active' | 'fired' | 'cancelled' | 'expired' | 'error'
  expires_at TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_checked_at TEXT,
  last_fired_at TEXT,
  last_error TEXT,
  fire_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'dex',   -- 'ceo' | 'dex' | 'sub-agent:...'
  parent_action_id TEXT REFERENCES audit_log(id),  -- ledger row that caused this monitor to be created
  label TEXT                                -- human-readable ("work 2h on project X")
);

CREATE INDEX IF NOT EXISTS idx_monitors_active ON dex_monitors(status, kind) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_monitors_project ON dex_monitors(project_id, status);
CREATE INDEX IF NOT EXISTS idx_monitors_expires ON dex_monitors(expires_at) WHERE expires_at IS NOT NULL AND status = 'active';
