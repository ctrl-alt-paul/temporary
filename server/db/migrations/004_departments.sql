-- Departments: company org structure
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  model_primary TEXT,
  model_secondary TEXT,
  token_budget INTEGER,
  is_active INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  playbook_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed default departments
INSERT OR IGNORE INTO departments (id, name, role, sort_order, is_active) VALUES
  ('product', 'Product', 'Requirements, specs, user stories, competitive research', 1, 1),
  ('design', 'Design', 'UI/UX design, wireframes, component specs, interaction patterns', 2, 0),
  ('engineering', 'Engineering', 'Implementation, code, tests, PRs, technical architecture', 3, 1),
  ('qa', 'QA', 'Test plans, test execution, edge cases, regression, acceptance', 4, 0),
  ('ops', 'Ops', 'Deployment, monitoring, infrastructure, incident response', 5, 0),
  ('marketing', 'Marketing', 'Landing pages, copy, launch strategy, positioning', 6, 0);
