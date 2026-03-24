-- Add operational/DevOps fields to projects table.
-- These power the DevOps page: service management, git, ports, etc.
-- Projects born from briefs get these populated during setup;
-- pre-existing projects (like Mission Control itself) are seeded below.

ALTER TABLE projects ADD COLUMN slug TEXT;
ALTER TABLE projects ADD COLUMN path TEXT;
ALTER TABLE projects ADD COLUMN runtime_type TEXT DEFAULT 'none';       -- none, static, node, python, etc.
ALTER TABLE projects ADD COLUMN service_name TEXT;                      -- systemd user service name
ALTER TABLE projects ADD COLUMN port INTEGER;                           -- primary port (if applicable)
ALTER TABLE projects ADD COLUMN github_repo TEXT;                       -- owner/repo (if connected)
ALTER TABLE projects ADD COLUMN tech_stack TEXT DEFAULT '[]';           -- JSON array of strings
ALTER TABLE projects ADD COLUMN description TEXT;

-- Unique constraint on slug (only non-null slugs must be unique)
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug) WHERE slug IS NOT NULL;

-- Backfill slugs for any existing projects (simple lowercase + hyphen from name).
-- SQLite doesn't have regex replace, so we use a basic LOWER + REPLACE approach.
-- This handles common cases; the app's generateSlug() handles edge cases going forward.
UPDATE projects
SET slug = REPLACE(REPLACE(REPLACE(REPLACE(LOWER(name), ' ', '-'), '.', ''), ',', ''), '''', '')
WHERE slug IS NULL;

-- Seed Mission Control as a project if it doesn't already exist.
-- Use INSERT OR IGNORE so it's safe if MC was already created via a brief.
INSERT OR IGNORE INTO projects (id, name, slug, path, runtime_type, service_name, port, github_repo, tech_stack, description, stage, status)
VALUES (
  'project-mission-control',
  'Project Studio',
  'mission-control',
  '~/.openclaw/workspace/projects/mission-control',
  'node',
  'mission-control-dev',
  9090,
  'ctrl-alt-paul/Mission-Control',
  '["React","Vite","TypeScript","Tailwind","better-sqlite3"]',
  'AI-first product company operating platform',
  'maintain',
  'active'
);
