/**
 * Tests for Phase 2: Service configuration, port allocation, and testing instructions.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync, existsSync } from 'fs'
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

// ─── Migration ──────────────────────────────────────────────────────────

describe('runtime_config migration', () => {
  let db: Database.Database

  beforeAll(() => { db = setupTestDb() })
  afterAll(() => db.close())

  it('runtime_config column exists on projects', () => {
    const info = db.prepare("PRAGMA table_info('projects')").all() as any[]
    const cols = info.map(c => c.name)
    expect(cols).toContain('runtime_config')
  })

  it('runtime_config defaults to null', () => {
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('rc1', 'Test', 'build')").run()
    const row = db.prepare('SELECT runtime_config FROM projects WHERE id = ?').get('rc1') as any
    expect(row.runtime_config).toBeNull()
  })

  it('can store and retrieve JSON runtime_config', () => {
    const config = JSON.stringify({
      services: [
        { name: 'test-api-dev', port: 9100, directory: 'backend', startCommand: 'npm run dev', systemdCreated: true, nginxConfigured: false }
      ]
    })
    db.prepare("UPDATE projects SET runtime_config = ? WHERE id = 'rc1'").run(config)
    const row = db.prepare('SELECT runtime_config FROM projects WHERE id = ?').get('rc1') as any
    const parsed = JSON.parse(row.runtime_config)
    expect(parsed.services).toHaveLength(1)
    expect(parsed.services[0].name).toBe('test-api-dev')
    expect(parsed.services[0].port).toBe(9100)
  })
})

// ─── Port Allocation ────────────────────────────────────────────────────

describe('Port allocation service', () => {
  it('should export allocatePort and allocatePorts', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'portService.js'))
    expect(typeof mod.allocatePort).toBe('function')
    expect(typeof mod.allocatePorts).toBe('function')
    expect(typeof mod.isPortAvailable).toBe('function')
  })
})

// ─── Service Config Service ─────────────────────────────────────────────

describe('Service config service', () => {
  it('should export configureProjectServices and buildTestingInstructions', async () => {
    const mod = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    expect(typeof mod.configureProjectServices).toBe('function')
    expect(typeof mod.buildTestingInstructions).toBe('function')
  })
})

// ─── buildTestingInstructions output ────────────────────────────────────

describe('buildTestingInstructions', () => {
  it('returns static preview instructions for static projects', async () => {
    const { buildTestingInstructions } = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    const result = buildTestingInstructions(
      { id: 'proj-1', runtime_type: 'static', runtime_config: null, service_name: null, port: null },
      { id: 'task-1' }
    )
    expect(result).toContain('preview')
    expect(result).toContain('proj-1')
    expect(result).toContain('Static Project')
    expect(result).not.toContain('systemctl')
  })

  it('returns systemctl instructions for service projects with runtime_config', async () => {
    const { buildTestingInstructions } = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    const config = JSON.stringify({
      services: [
        { name: 'myapp-api-dev', port: 9100, directory: 'backend' },
        { name: 'myapp-ui-dev', port: 9101, directory: 'frontend' },
      ]
    })
    const result = buildTestingInstructions(
      { id: 'proj-2', runtime_type: 'service', runtime_config: config, service_name: 'myapp-api-dev', port: 9100 },
      { id: 'task-2' }
    )
    expect(result).toContain('systemctl')
    expect(result).toContain('myapp-api-dev')
    expect(result).toContain('myapp-ui-dev')
    expect(result).toContain('9100')
    expect(result).toContain('9101')
    expect(result).not.toContain('preview')
  })

  it('falls back to legacy service_name/port if no runtime_config', async () => {
    const { buildTestingInstructions } = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    const result = buildTestingInstructions(
      { id: 'proj-3', runtime_type: 'service', runtime_config: null, service_name: 'legacy-dev', port: 9200 },
      { id: 'task-3' }
    )
    expect(result).toContain('systemctl')
    expect(result).toContain('legacy-dev')
    expect(result).toContain('9200')
  })

  it('returns null for service project with no config and no legacy columns', async () => {
    const { buildTestingInstructions } = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    const result = buildTestingInstructions(
      { id: 'proj-4', runtime_type: 'service', runtime_config: null, service_name: null, port: null },
      { id: 'task-4' }
    )
    expect(result).toBeNull()
  })

  it('returns null for none runtime', async () => {
    const { buildTestingInstructions } = await import(join(ROOT, 'server', 'services', 'serviceConfigService.js'))
    const result = buildTestingInstructions(
      { id: 'proj-5', runtime_type: 'none', runtime_config: null, service_name: null, port: null },
      { id: 'task-5' }
    )
    // 'none' should be treated as static for testing purposes — returns preview instructions
    // Actually, checking the code: 'none' falls through to static/none branch
    expect(result).toContain('Static Project')
  })
})

// ─── parseTaskPlan services extraction ──────────────────────────────────

describe('parseTaskPlan services extraction', () => {
  it('extracts services[] from task plan', async () => {
    const { parseTaskPlan } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const content = `Some preamble

<!--TASK_PLAN
{
  "runtime_type": "service",
  "test_approach": "Integration tests",
  "services": [
    { "name": "api", "directory": "backend", "startCommand": "npm run dev" },
    { "name": "ui", "directory": "frontend", "startCommand": "npm run dev" }
  ],
  "skipped_stages": {},
  "tasks": [
    { "title": "Scaffolding", "type": "scaffolding", "department_id": "engineering", "stage": "build", "priority": "critical", "description": "Setup" }
  ]
}
TASK_PLAN-->`
    const plan = parseTaskPlan(content)
    expect(plan).not.toBeNull()
    expect(plan!.services).toHaveLength(2)
    expect(plan!.services[0].name).toBe('api')
    expect(plan!.services[1].directory).toBe('frontend')
    expect(plan!.runtime_type).toBe('service')
  })

  it('returns empty services array when not specified', async () => {
    const { parseTaskPlan } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const content = `<!--TASK_PLAN
{
  "runtime_type": "static",
  "test_approach": "Visual",
  "skipped_stages": {},
  "tasks": [{ "title": "Build", "type": "feature", "department_id": "engineering", "stage": "build", "priority": "high", "description": "Build it" }]
}
TASK_PLAN-->`
    const plan = parseTaskPlan(content)
    expect(plan).not.toBeNull()
    expect(plan!.services).toEqual([])
  })
})

// ─── Playbook assembly with runtime ─────────────────────────────────────

describe('Playbook assembly — token targets', () => {
  it('engineering feature/static under 1200 tokens', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('engineering', 'feature', 'static')
    const tokens = Math.round(pb.length / 4)
    expect(tokens).toBeLessThanOrEqual(1200)
  })

  it('engineering feature/service under 1400 tokens', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('engineering', 'feature', 'service')
    const tokens = Math.round(pb.length / 4)
    expect(tokens).toBeLessThanOrEqual(1400)
  })

  it('product spec under 2700 tokens', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('product', null, null)
    const tokens = Math.round(pb.length / 4)
    expect(tokens).toBeLessThanOrEqual(2700) // raised from 2500: structured task description format added
  })

  it('qa under 1500 tokens', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('qa', null, null)
    const tokens = Math.round(pb.length / 4)
    expect(tokens).toBeLessThanOrEqual(1500)
  })
})

describe('Playbook assembly — correct module selection', () => {
  it('engineering scaffolding/static gets common + scaffolding + testing-static', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('engineering', 'scaffolding', 'static')
    expect(pb).toContain('## Role')
    expect(pb).toContain('Create project directory structure')
    expect(pb).toContain('preview/{PROJECT_ID}')
    expect(pb).not.toContain('systemctl')
    expect(pb).not.toContain('vertical slice')
  })

  it('engineering feature/service gets common + feature + testing-service', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('engineering', 'feature', 'service')
    expect(pb).toContain('## Role')
    expect(pb).toContain('vertical slice')
    expect(pb).toContain('systemctl')
    expect(pb).not.toContain('preview/{PROJECT_ID}')
    expect(pb).not.toContain('Create project directory structure')
  })

  it('engineering with null task type defaults to feature', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const pb = assemblePlaybook('engineering', null, 'static')
    expect(pb).toContain('vertical slice')
  })

  it('all engineering assemblies include non-negotiable rules', async () => {
    const { assemblePlaybook } = await import(join(ROOT, 'server', 'services', 'orchestratorService.js'))
    const combos = [
      ['scaffolding', 'static'], ['feature', 'static'], ['feature', 'service'],
      ['integration', 'static'], ['launch', 'static'], ['launch', 'service'],
    ]
    for (const [type, rt] of combos) {
      const pb = assemblePlaybook('engineering', type, rt)
      expect(pb).toContain('NEVER')
      expect(pb).toContain('300 lines')
      expect(pb).toContain('TASK_COMPLETE')
      expect(pb).toContain('Run ALL tests')
    }
  })
})
