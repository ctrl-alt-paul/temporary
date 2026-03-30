-- GitHub lifecycle: push controls, push retry, default branch detection
ALTER TABLE projects ADD COLUMN github_push_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN github_push_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN default_branch TEXT NOT NULL DEFAULT 'main';
