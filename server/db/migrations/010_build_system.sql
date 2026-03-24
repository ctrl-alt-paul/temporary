-- Build system: validation loop, task types, project runtime config.

-- Add validating status support + task metadata
ALTER TABLE tasks ADD COLUMN task_type TEXT DEFAULT 'feature';          -- scaffolding, feature, integration
ALTER TABLE tasks ADD COLUMN validation_attempts INTEGER DEFAULT 0;
ALTER TABLE tasks ADD COLUMN depends_on TEXT;                           -- JSON array of task IDs (future DAG)

-- Add runtime commands to projects (set during scaffolding)
ALTER TABLE projects ADD COLUMN test_command TEXT;                      -- e.g. "npm test", "pytest"
ALTER TABLE projects ADD COLUMN verify_command TEXT;                    -- e.g. "timeout 10s npm run dev"

-- Add file manifest + validation results to deliverables
ALTER TABLE task_deliverables ADD COLUMN files_json TEXT;               -- JSON array of {path, action}
ALTER TABLE task_deliverables ADD COLUMN validation_json TEXT;          -- JSON validation check results
