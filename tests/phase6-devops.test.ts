import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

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

describe('Migration 008: DevOps fields', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => db.close())

  it('should add new columns to projects table', () => {
    const cols = db.prepare("PRAGMA table_info(projects)").all() as { name: string }[]
    const colNames = cols.map(c => c.name)

    expect(colNames).toContain('slug')
    expect(colNames).toContain('path')
    expect(colNames).toContain('runtime_type')
    expect(colNames).toContain('service_name')
    expect(colNames).toContain('port')
    expect(colNames).toContain('github_repo')
    expect(colNames).toContain('tech_stack')
    expect(colNames).toContain('description')
  })

  it('should seed Mission Control project', () => {
    const mc = db.prepare("SELECT * FROM projects WHERE id = 'project-mission-control'").get() as any
    expect(mc).toBeTruthy()
    expect(mc.name).toBe('Project Studio')
    expect(mc.slug).toBe('mission-control')
    expect(mc.service_name).toBe('mission-control-dev')
    expect(mc.port).toBe(9090)
    expect(mc.github_repo).toBe('ctrl-alt-paul/Mission-Control')
    expect(mc.runtime_type).toBe('node')
    expect(mc.stage).toBe('maintain')
    expect(mc.status).toBe('active')
    expect(mc.path).toBe('~/.openclaw/workspace/projects/mission-control')

    const techStack = JSON.parse(mc.tech_stack)
    expect(techStack).toContain('React')
    expect(techStack).toContain('Vite')
    expect(techStack).toContain('TypeScript')
  })

  it('should enforce unique slug constraint', () => {
    db.prepare("INSERT INTO projects (id, name, slug, stage, status) VALUES ('p1', 'Test', 'test-slug', 'idea', 'active')").run()

    expect(() => {
      db.prepare("INSERT INTO projects (id, name, slug, stage, status) VALUES ('p2', 'Test2', 'test-slug', 'idea', 'active')").run()
    }).toThrow()
  })

  it('should allow multiple null slugs (partial unique index)', () => {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('p3', 'No Slug 1', 'idea', 'active')").run()
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('p4', 'No Slug 2', 'idea', 'active')").run()

    const p3 = db.prepare("SELECT * FROM projects WHERE id = 'p3'").get() as any
    const p4 = db.prepare("SELECT * FROM projects WHERE id = 'p4'").get() as any
    expect(p3.slug).toBeNull()
    expect(p4.slug).toBeNull()
  })

  it('should default runtime_type to none', () => {
    const p3 = db.prepare("SELECT * FROM projects WHERE id = 'p3'").get() as any
    expect(p3.runtime_type).toBe('none')
  })

  it('should default tech_stack to empty JSON array', () => {
    const p3 = db.prepare("SELECT * FROM projects WHERE id = 'p3'").get() as any
    expect(p3.tech_stack).toBe('[]')
  })
})

describe('Slug generation', () => {
  it('should generate a valid slug from project name', () => {
    // Inline the slug generation logic for testing (mirrors projectService.generateSlug)
    function generateSlug(name: string): string {
      return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
    }

    expect(generateSlug('Modern Snake Game')).toBe('modern-snake-game')
    expect(generateSlug('Bankaroo')).toBe('bankaroo')
    expect(generateSlug('  My Cool App!  ')).toBe('my-cool-app')
    expect(generateSlug('AI-First SaaS Platform')).toBe('ai-first-saas-platform')
    expect(generateSlug('Project 123')).toBe('project-123')
    expect(generateSlug('---leading---')).toBe('leading')
  })

  it('should truncate very long names to 60 chars', () => {
    function generateSlug(name: string): string {
      return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
    }

    const longName = 'A'.repeat(100)
    expect(generateSlug(longName).length).toBeLessThanOrEqual(60)
  })
})

describe('DevOps project queries', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    // Add some test projects with DevOps fields
    db.prepare(`
      INSERT INTO projects (id, name, slug, path, runtime_type, service_name, port, github_repo, tech_stack, description, stage, status)
      VALUES ('dp1', 'Test App', 'test-app', '~/projects/test-app', 'node', 'test-app-dev', 3000, 'user/test-app', '["Node","Express"]', 'A test app', 'build', 'active')
    `).run()
    db.prepare(`
      INSERT INTO projects (id, name, slug, path, runtime_type, tech_stack, description, stage, status)
      VALUES ('dp2', 'Static Site', 'static-site', '~/projects/static-site', 'static', '[]', 'A static site', 'build', 'active')
    `).run()
    db.prepare(`
      INSERT INTO projects (id, name, slug, stage, status)
      VALUES ('dp3', 'Archived Thing', 'archived', 'idea', 'archived')
    `).run()
  })

  afterAll(() => db.close())

  it('should list non-archived projects with DevOps fields', () => {
    const rows = db.prepare(`
      SELECT id, name, slug, path, runtime_type, service_name, port, github_repo, tech_stack, stage, status
      FROM projects WHERE status != 'archived' ORDER BY updated_at DESC
    `).all() as any[]

    // Should include seeded Mission Control + our test projects, but NOT archived
    const ids = rows.map(r => r.id)
    expect(ids).toContain('project-mission-control')
    expect(ids).toContain('dp1')
    expect(ids).toContain('dp2')
    expect(ids).not.toContain('dp3')
  })

  it('should return correct DevOps data for a project with service', () => {
    const row = db.prepare("SELECT * FROM projects WHERE id = 'dp1'").get() as any
    expect(row.service_name).toBe('test-app-dev')
    expect(row.port).toBe(3000)
    expect(row.runtime_type).toBe('node')
    expect(row.github_repo).toBe('user/test-app')
    expect(JSON.parse(row.tech_stack)).toEqual(['Node', 'Express'])
  })

  it('should return null service fields for static projects', () => {
    const row = db.prepare("SELECT * FROM projects WHERE id = 'dp2'").get() as any
    expect(row.service_name).toBeNull()
    expect(row.port).toBeNull()
    expect(row.runtime_type).toBe('static')
  })
})

describe('Project creation with DevOps fields', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    // Create a test idea + brief for project creation
    db.prepare("INSERT INTO ideas (id, name, status) VALUES ('idea-1', 'Cool App', 'exploring')").run()
    db.prepare(`
      INSERT INTO briefs (id, idea_id, version, status, content_json)
      VALUES ('brief-1', 'idea-1', 1, 'approved', '${JSON.stringify({ name: 'Cool App', description: 'A cool app', techStack: ['React', 'Node'] })}')
    `).run()
  })

  afterAll(() => db.close())

  it('should create a project with slug and description from brief', () => {
    const brief = db.prepare("SELECT * FROM briefs WHERE id = 'brief-1'").get() as any
    const content = JSON.parse(brief.content_json)

    // Simulate createProjectFromBrief logic
    const slug = content.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    const techStack = content.techStack || []
    const description = content.description || ''

    db.prepare(`
      INSERT INTO projects (id, name, slug, description, tech_stack, stage, status)
      VALUES ('proj-new', ?, ?, ?, ?, 'brief', 'active')
    `).run(content.name, slug, description, JSON.stringify(techStack))

    const project = db.prepare("SELECT * FROM projects WHERE id = 'proj-new'").get() as any
    expect(project.name).toBe('Cool App')
    expect(project.slug).toBe('cool-app')
    expect(project.description).toBe('A cool app')
    expect(JSON.parse(project.tech_stack)).toEqual(['React', 'Node'])
    expect(project.stage).toBe('brief')
  })
})

describe('Migration 009: Ports JSON', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
  })

  afterAll(() => db.close())

  it('should add ports column to projects table', () => {
    const cols = db.prepare("PRAGMA table_info(projects)").all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('ports')
  })

  it('should backfill Mission Control with both ports', () => {
    const mc = db.prepare("SELECT ports FROM projects WHERE id = 'project-mission-control'").get() as any
    const ports = JSON.parse(mc.ports)
    expect(ports).toHaveLength(2)
    expect(ports[0]).toEqual({ label: 'UI', port: 9090 })
    expect(ports[1]).toEqual({ label: 'Proxy', port: 9091 })
  })

  it('should default ports to empty array for other projects', () => {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES ('ports-test', 'Test', 'idea', 'active')").run()
    const row = db.prepare("SELECT ports FROM projects WHERE id = 'ports-test'").get() as any
    expect(JSON.parse(row.ports)).toEqual([])
  })
})
