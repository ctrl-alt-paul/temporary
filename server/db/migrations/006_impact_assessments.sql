-- Impact assessments: triggered when a brief is regenerated (v2+).
-- Tracks brief diff, per-task impact analysis, and CEO decisions.

CREATE TABLE IF NOT EXISTS impact_assessments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  from_brief_id TEXT NOT NULL,
  to_brief_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending, analysing, ready, reviewed, dismissed
  diff_json TEXT,                          -- structured brief diff (field-level changes)
  summary TEXT,                            -- human-readable summary of what changed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  FOREIGN KEY (from_brief_id) REFERENCES briefs(id) ON DELETE CASCADE,
  FOREIGN KEY (to_brief_id) REFERENCES briefs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS impact_assessment_items (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  impact_level TEXT NOT NULL DEFAULT 'none',  -- none, minor, major, invalidated
  reasoning TEXT,                              -- LLM explanation of why this task is affected
  recommendation TEXT NOT NULL DEFAULT 'keep', -- keep, update, remove, review
  ceo_decision TEXT,                           -- approved, dismissed, modified
  ceo_notes TEXT,
  decided_at TEXT,
  FOREIGN KEY (assessment_id) REFERENCES impact_assessments(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

-- Questions Dex needs answered before finalising assessment
CREATE TABLE IF NOT EXISTS impact_assessment_questions (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending, answered
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  answered_at TEXT,
  FOREIGN KEY (assessment_id) REFERENCES impact_assessments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_impact_assessments_project ON impact_assessments(project_id);
CREATE INDEX IF NOT EXISTS idx_impact_items_assessment ON impact_assessment_items(assessment_id);
CREATE INDEX IF NOT EXISTS idx_impact_questions_assessment ON impact_assessment_questions(assessment_id);
