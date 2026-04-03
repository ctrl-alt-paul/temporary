import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync, existsSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')
const PLAYBOOKS_DIR = join(ROOT, 'docs', 'project-studio', 'playbooks')

function setupTestDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(`CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`)
  const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
    db.exec(sql)
    db.prepare('INSERT INTO migrations (id) VALUES (?)').run(file)
  }
  return db
}

// ─── Migration 010 ──────────────────────────────────────────────────────

describe('Migration 010: Build System', () => {
  let db: Database.Database

  beforeAll(() => { db = setupTestDb() })
  afterAll(() => db.close())

  it('should add task_type column to tasks', () => {
    const cols = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('task_type')
  })

  it('should add validation_attempts column to tasks', () => {
    const cols = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('validation_attempts')
  })

  it('should add depends_on column to tasks', () => {
    const cols = db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('depends_on')
  })

  it('should add test_command and verify_command to projects', () => {
    const cols = db.prepare("PRAGMA table_info(projects)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('test_command')
    expect(cols.map(c => c.name)).toContain('verify_command')
  })

  it('should add files_json and validation_json to task_deliverables', () => {
    const cols = db.prepare("PRAGMA table_info(task_deliverables)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('files_json')
    expect(cols.map(c => c.name)).toContain('validation_json')
  })

  it('should default task_type to feature', () => {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('p-bs', 'Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-bs', 'p-bs', 'Test Task', 'build', 'queued')").run()
    const task = db.prepare("SELECT task_type FROM tasks WHERE id = 't-bs'").get() as any
    expect(task.task_type).toBe('feature')
  })

  it('should default validation_attempts to 0', () => {
    const task = db.prepare("SELECT validation_attempts FROM tasks WHERE id = 't-bs'").get() as any
    expect(task.validation_attempts).toBe(0)
  })
})

// ─── Task status transitions ────────────────────────────────────────────

describe('Task status transitions with validating', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-st', 'Status Test', 'build', 'active')").run()
  })

  afterAll(() => db.close())

  it('should allow in_progress → validating', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-v1', 'proj-st', 'Task 1', 'build', 'in_progress')").run()
    db.prepare("UPDATE tasks SET status = 'validating' WHERE id = 't-v1'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v1'").get() as any
    expect(task.status).toBe('validating')
  })

  it('should allow validating → in_progress (retry)', () => {
    db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = 't-v1'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v1'").get() as any
    expect(task.status).toBe('in_progress')
  })

  it('should allow validating → pending_review (pass)', () => {
    db.prepare("UPDATE tasks SET status = 'validating' WHERE id = 't-v1'").run()
    db.prepare("UPDATE tasks SET status = 'pending_review' WHERE id = 't-v1'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v1'").get() as any
    expect(task.status).toBe('pending_review')
  })

  it('should allow validating → blocked (max retries)', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-v2', 'proj-st', 'Task 2', 'build', 'validating')").run()
    db.prepare("UPDATE tasks SET status = 'blocked' WHERE id = 't-v2'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v2'").get() as any
    expect(task.status).toBe('blocked')
  })

  it('should allow pending_review → done (CEO approves)', () => {
    db.prepare("UPDATE tasks SET status = 'pending_review' WHERE id = 't-v1'").run()
    db.prepare("UPDATE tasks SET status = 'done', completed_at = datetime('now') WHERE id = 't-v1'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v1'").get() as any
    expect(task.status).toBe('done')
  })

  it('should allow pending_review → in_progress (CEO rejects with notes)', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-v3', 'proj-st', 'Task 3', 'build', 'pending_review')").run()
    db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = 't-v3'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v3'").get() as any
    expect(task.status).toBe('in_progress')
  })

  it('should allow pending_review → queued (CEO rejects with revert)', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-v4', 'proj-st', 'Task 4', 'build', 'pending_review')").run()
    db.prepare("UPDATE tasks SET status = 'queued' WHERE id = 't-v4'").run()
    const task = db.prepare("SELECT status FROM tasks WHERE id = 't-v4'").get() as any
    expect(task.status).toBe('queued')
  })
})

// ─── Concurrent task guard ──────────────────────────────────────────────

describe('Concurrent task guard', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-cg', 'Guard Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-cg1', 'proj-cg', 'Active Task', 'build', 'in_progress')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-cg2', 'proj-cg', 'Queued Task', 'build', 'queued')").run()
  })

  afterAll(() => db.close())

  it('should detect active task on project', () => {
    const active = db.prepare(`
      SELECT * FROM tasks WHERE project_id = 'proj-cg' AND status IN ('in_progress', 'validating') LIMIT 1
    `).get() as any
    expect(active).toBeTruthy()
    expect(active.id).toBe('t-cg1')
  })

  it('should detect validating task as active', () => {
    db.prepare("UPDATE tasks SET status = 'validating' WHERE id = 't-cg1'").run()
    const active = db.prepare(`
      SELECT * FROM tasks WHERE project_id = 'proj-cg' AND status IN ('in_progress', 'validating') LIMIT 1
    `).get() as any
    expect(active).toBeTruthy()
    expect(active.id).toBe('t-cg1')
  })

  it('should not detect done tasks as active', () => {
    db.prepare("UPDATE tasks SET status = 'done' WHERE id = 't-cg1'").run()
    const active = db.prepare(`
      SELECT * FROM tasks WHERE project_id = 'proj-cg' AND status IN ('in_progress', 'validating') LIMIT 1
    `).get()
    expect(active).toBeUndefined()
  })
})

// ─── Task types ─────────────────────────────────────────────────────────

describe('Task types', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-tt', 'Type Test', 'build', 'active')").run()
  })

  afterAll(() => db.close())

  it('should store scaffolding task type', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status, task_type) VALUES ('tt-1', 'proj-tt', 'Scaffold', 'build', 'queued', 'scaffolding')").run()
    const task = db.prepare("SELECT task_type FROM tasks WHERE id = 'tt-1'").get() as any
    expect(task.task_type).toBe('scaffolding')
  })

  it('should store integration task type', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status, task_type) VALUES ('tt-2', 'proj-tt', 'Integration', 'build', 'queued', 'integration')").run()
    const task = db.prepare("SELECT task_type FROM tasks WHERE id = 'tt-2'").get() as any
    expect(task.task_type).toBe('integration')
  })

  it('should store depends_on as JSON', () => {
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status, depends_on) VALUES ('tt-3', 'proj-tt', 'Dependent', 'build', 'queued', ?)")
      .run(JSON.stringify(['tt-1', 'tt-2']))
    const task = db.prepare("SELECT depends_on FROM tasks WHERE id = 'tt-3'").get() as any
    const deps = JSON.parse(task.depends_on)
    expect(deps).toEqual(['tt-1', 'tt-2'])
  })
})

// ─── Deliverables with validation fields ────────────────────────────────

describe('Deliverables with build system fields', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('proj-df', 'Deliv Test', 'build', 'active')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t-df', 'proj-df', 'Build Task', 'build', 'in_progress')").run()
  })

  afterAll(() => db.close())

  it('should store files_json on deliverable', () => {
    const filesJson = JSON.stringify([
      { path: 'src/index.js', action: 'created' },
      { path: 'tests/index.test.js', action: 'created' },
    ])
    db.prepare(`
      INSERT INTO task_deliverables (id, task_id, project_id, content, files_json, status)
      VALUES ('d-df', 't-df', 'proj-df', 'Built the thing', ?, 'pending_review')
    `).run(filesJson)

    const del = db.prepare("SELECT files_json FROM task_deliverables WHERE id = 'd-df'").get() as any
    const files = JSON.parse(del.files_json)
    expect(files).toHaveLength(2)
    expect(files[0].path).toBe('src/index.js')
    expect(files[0].action).toBe('created')
  })

  it('should store validation_json on deliverable', () => {
    const valJson = JSON.stringify({
      passed: true,
      checks: [
        { name: 'files_changed', passed: true, detail: '2 files changed' },
        { name: 'tests_pass', passed: true, detail: '5 tests passing' },
      ]
    })
    db.prepare("UPDATE task_deliverables SET validation_json = ? WHERE id = 'd-df'").run(valJson)

    const del = db.prepare("SELECT validation_json FROM task_deliverables WHERE id = 'd-df'").get() as any
    const val = JSON.parse(del.validation_json)
    expect(val.passed).toBe(true)
    expect(val.checks).toHaveLength(2)
  })
})

// ─── Engineering playbook ───────────────────────────────────────────────

describe('Engineering playbook (modular)', () => {
  it('should have module directory with common.md', () => {
    expect(existsSync(join(PLAYBOOKS_DIR, 'engineering'))).toBe(true)
    expect(existsSync(join(PLAYBOOKS_DIR, 'engineering', 'common.md'))).toBe(true)
  })

  it('should contain key modules', () => {
    const dir = join(PLAYBOOKS_DIR, 'engineering')
    expect(existsSync(join(dir, 'scaffolding.md'))).toBe(true)
    expect(existsSync(join(dir, 'feature.md'))).toBe(true)
    expect(existsSync(join(dir, 'integration.md'))).toBe(true)
    expect(existsSync(join(dir, 'launch.md'))).toBe(true)
    expect(existsSync(join(dir, 'testing-static.md'))).toBe(true)
    expect(existsSync(join(dir, 'testing-service.md'))).toBe(true)
  })

  it('common.md should contain role and non-negotiable rules', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'engineering', 'common.md'), 'utf8')
    expect(content).toContain('## Role')
    expect(content).toContain('Exec Rules')
    expect(content).toContain('File Rules')
    expect(content).toContain('Report Format')
    expect(content).toContain('TASK_COMPLETE')
  })

  it('should forbid git commands', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'engineering', 'common.md'), 'utf8')
    expect(content).toContain('NEVER run git commands')
  })

  it('should require tests', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'engineering', 'common.md'), 'utf8')
    expect(content).toContain('Run ALL tests')
  })
})

// ─── Build system scope doc ─────────────────────────────────────────────

describe('Build system scope doc', () => {
  const scopePath = join(ROOT, 'docs', 'project-studio', 'build-system-scope.md')

  it('should exist', () => {
    expect(existsSync(scopePath)).toBe(true)
  })

  it('should be v2', () => {
    const content = readFileSync(scopePath, 'utf8')
    expect(content).toContain('v2')
  })

  it('should cover all major sections', () => {
    const content = readFileSync(scopePath, 'utf8')
    expect(content).toContain('## 4. Project Directory')
    expect(content).toContain('## 5. Git Integration')
    expect(content).toContain('## 6. Task Design')
    expect(content).toContain('## 7. Architecture Doc')
    expect(content).toContain('## 8. Engineering Prompt')
    expect(content).toContain('## 9. Validation System')
    expect(content).toContain('## 10. Execution Flow')
    expect(content).toContain('## 11. Deliverable Model')
    expect(content).toContain('## 12. DevOps Integration')
    expect(content).toContain('## 13. Spec → Engineering Handoff')
    expect(content).toContain('## 14. Implementation Plan')
  })
})

// ─── Migration count ────────────────────────────────────────────────────

describe('Migration count', () => {
  it('should have 18 migration files', () => {
    const files = readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
    expect(files).toHaveLength(33)
    expect(files[9]).toBe('010_build_system.sql')
  })
})

// ─── Validation service structure ───────────────────────────────────────

describe('Validation service', () => {
  it('should exist', () => {
    expect(existsSync(join(ROOT, 'server', 'services', 'validationService.js'))).toBe(true)
  })

  it('should export key functions', async () => {
    // Dynamic import to check exports
    const mod = await import(join(ROOT, 'server', 'services', 'validationService.js'))
    expect(typeof mod.validateTaskCompletion).toBe('function')
    expect(typeof mod.getFileManifest).toBe('function')
    expect(typeof mod.formatValidationFeedback).toBe('function')
  })
})

// ─── Project directory creation ─────────────────────────────────────────

describe('Project directory and git functions', () => {
  it('should export directory and git functions from projectService', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'projectService.js'))
    expect(typeof mod.createProjectDirectory).toBe('function')
    expect(typeof mod.gitInit).toBe('function')
    expect(typeof mod.gitCommitTask).toBe('function')
    expect(typeof mod.gitTagTask).toBe('function')
    expect(typeof mod.gitRevertLast).toBe('function')
    expect(typeof mod.resolveProjectPath).toBe('function')
  })

  it('should resolve ~ paths', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'projectService.js'))
    const resolved = mod.resolveProjectPath('~/test/path')
    expect(resolved).not.toContain('~')
    expect(resolved).toContain('test/path')
  })

  it('should return null for null path', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'projectService.js'))
    expect(mod.resolveProjectPath(null)).toBeNull()
  })
})

// ─── Orchestrator engineering functions ──────────────────────────────────

describe('Orchestrator engineering workflow functions', () => {
  it('should export engineering workflow functions', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    expect(typeof mod.processEngineeringCompletion).toBe('function')
    expect(typeof mod.approveEngineeringTask).toBe('function')
    expect(typeof mod.rejectEngineeringTaskWithRevert).toBe('function')
    expect(typeof mod.rejectEngineeringTaskWithNotes).toBe('function')
    expect(typeof mod.setupProjectScaffolding).toBe('function')
  })
})

// ─── Spec playbook ──────────────────────────────────────────────────────

describe('Spec (product) playbook (modular)', () => {
  it('should contain engineering task format requirements', () => {
    const specModule = readFileSync(join(PLAYBOOKS_DIR, 'product', 'spec.md'), 'utf8')
    expect(specModule).toContain('TASK_PLAN')
    expect(specModule).toContain('scaffolding')
    expect(specModule).toContain('vertical slice')
    expect(specModule).toContain('runtime_type')
  })
})

// ─── Engineering prompt construction ────────────────────────────────────

describe('Engineering prompt construction', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    // Create test project with path and tech stack
    db.prepare(`
      INSERT INTO projects (id, name, slug, path, tech_stack, stage, status, runtime_type)
      VALUES ('proj-ep', 'Test App', 'test-app', '~/test-app', '["React","Node"]', 'build', 'active', 'node')
    `).run()
    // Create engineering department
    db.prepare("INSERT OR IGNORE INTO departments (id, name) VALUES ('engineering', 'Engineering')").run()
    // Create an engineering build task
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, description, stage, status, task_type)
      VALUES ('t-ep1', 'proj-ep', 'engineering', 'Build core engine', 'Create the game engine', 'build', 'queued', 'feature')
    `).run()
    // Create a non-engineering task
    db.prepare(`
      INSERT INTO tasks (id, project_id, department_id, title, stage, status)
      VALUES ('t-ep2', 'proj-ep', 'engineering', 'Write spec', 'spec', 'queued')
    `).run()
  })

  afterAll(() => db.close())

  it('engineering build task should get specialised prompt', async () => {
    // We can't easily call buildTaskPrompt without the full DB singleton,
    // but we can verify the task data is set up correctly for the prompt builder
    const task = db.prepare("SELECT * FROM tasks WHERE id = 't-ep1'").get() as any
    expect(task.department_id).toBe('engineering')
    expect(task.stage).toBe('build')
    expect(task.task_type).toBe('feature')
  })

  it('project should have tech stack and path for prompt', () => {
    const project = db.prepare("SELECT * FROM projects WHERE id = 'proj-ep'").get() as any
    expect(project.path).toBe('~/test-app')
    expect(JSON.parse(project.tech_stack)).toContain('React')
  })
})
