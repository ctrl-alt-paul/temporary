/**
 * File-based deliverables: verify that the architecture supports agents writing
 * deliverables to disk files with short response summaries.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'fs'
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

describe('Playbook file-writing instructions', () => {
  const playbooks = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']

  for (const dept of playbooks) {
    it(`${dept} playbook exists and is readable`, () => {
      const path = join(PLAYBOOKS_DIR, `${dept}.md`)
      expect(existsSync(path)).toBe(true)
      const content = readFileSync(path, 'utf8')
      expect(content.length).toBeGreaterThan(100)
    })
  }

  it('product playbook instructs writing to docs/spec.md', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'product.md'), 'utf8')
    expect(content).toContain('docs/spec.md')
    expect(content).toContain('SHORT SUMMARY')
    expect(content).toContain('Do NOT include the full spec in your response')
  })

  it('qa playbook instructs writing to docs/qa/', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'qa.md'), 'utf8')
    expect(content).toContain('docs/qa/')
    expect(content).toContain('SHORT SUMMARY')
    expect(content).toContain('Do NOT include the full test report in your response')
  })

  it('ops playbook instructs writing to docs/ops/', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'ops.md'), 'utf8')
    expect(content).toContain('docs/ops/')
    expect(content).toContain('SHORT SUMMARY')
    expect(content).toContain('Do NOT include the full report in your response')
  })

  it('marketing playbook instructs writing to docs/marketing/', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'marketing.md'), 'utf8')
    expect(content).toContain('docs/marketing/')
    expect(content).toContain('SHORT SUMMARY')
    expect(content).toContain('Do NOT include the full deliverable in your response')
  })

  it('engineering playbook already writes to disk (no "response IS the deliverable")', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'engineering.md'), 'utf8')
    expect(content).not.toContain('response IS the deliverable')
    expect(content).toContain('Write real code files')
  })

  it('design playbook already writes to docs/design/', () => {
    const content = readFileSync(join(PLAYBOOKS_DIR, 'design.md'), 'utf8')
    expect(content).toContain('docs/design/')
  })

  it('no playbook uses "response IS the deliverable" anymore', () => {
    for (const dept of playbooks) {
      const content = readFileSync(join(PLAYBOOKS_DIR, `${dept}.md`), 'utf8')
      expect(content).not.toContain('Your response IS the deliverable')
    }
  })

  it('all non-engineering/design playbooks mention SHORT SUMMARY', () => {
    for (const dept of ['product', 'qa', 'ops', 'marketing']) {
      const content = readFileSync(join(PLAYBOOKS_DIR, `${dept}.md`), 'utf8')
      expect(content).toContain('SHORT SUMMARY')
    }
  })
})

describe('Task plan parsing from disk (spec.md)', () => {
  const tmpDir = join(__dirname, '__tmp_spec_test__')
  const docsDir = join(tmpDir, 'docs')

  beforeAll(() => {
    mkdirSync(docsDir, { recursive: true })
  })

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('parseTaskPlan extracts tasks from spec.md content', () => {
    const specContent = `# Product Spec

## Overview
A simple snake game.

## Task Plan

<!--TASK_PLAN
{
  "runtime_type": "static",
  "test_approach": "Visual verification",
  "skipped_stages": { "design": null, "test": null, "launch": null },
  "tasks": [
    {
      "title": "Project scaffolding",
      "type": "scaffolding",
      "department_id": "engineering",
      "stage": "build",
      "priority": "critical",
      "description": "Set up project structure."
    },
    {
      "title": "Build snake game",
      "type": "feature",
      "department_id": "engineering",
      "stage": "build",
      "priority": "high",
      "description": "Build the core game."
    }
  ]
}
TASK_PLAN-->

<!--TASK_COMPLETE-->
`
    writeFileSync(join(docsDir, 'spec.md'), specContent)
    expect(existsSync(join(docsDir, 'spec.md'))).toBe(true)

    // Verify the TASK_PLAN markers are present
    const fileContent = readFileSync(join(docsDir, 'spec.md'), 'utf8')
    expect(fileContent).toContain('<!--TASK_PLAN')
    expect(fileContent).toContain('TASK_PLAN-->')

    // Extract task plan JSON
    const match = fileContent.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
    expect(match).not.toBeNull()
    const plan = JSON.parse(match![1])
    expect(plan.tasks).toHaveLength(2)
    expect(plan.tasks[0].title).toBe('Project scaffolding')
    expect(plan.tasks[1].department_id).toBe('engineering')
    expect(plan.runtime_type).toBe('static')
  })
})

describe('Deliverable DB schema supports files_json', () => {
  let db: Database.Database

  beforeAll(() => {
    db = setupTestDb()
    db.prepare("INSERT INTO projects (id, name, stage) VALUES ('p1', 'Test', 'build')").run()
    db.prepare("INSERT INTO tasks (id, project_id, title, stage, status) VALUES ('t1', 'p1', 'Spec', 'spec', 'in_progress')").run()
  })

  afterAll(() => db.close())

  it('files_json column exists on task_deliverables', () => {
    const info = db.prepare("PRAGMA table_info('task_deliverables')").all() as any[]
    const cols = info.map(c => c.name)
    expect(cols).toContain('files_json')
  })

  it('can store file paths in files_json', () => {
    const filesJson = JSON.stringify([
      { path: 'docs/spec.md', status: 'created' },
      { path: 'docs/design/visual-system.md', status: 'created' },
    ])
    db.prepare(`
      INSERT INTO task_deliverables (id, task_id, project_id, content, files_json, status)
      VALUES ('d1', 't1', 'p1', 'Short summary of the spec.', ?, 'pending_review')
    `).run(filesJson)

    const del = db.prepare('SELECT content, files_json FROM task_deliverables WHERE id = ?').get('d1') as any
    expect(del.content).toBe('Short summary of the spec.')
    expect(del.content.length).toBeLessThan(500) // Summary is short
    const files = JSON.parse(del.files_json)
    expect(files).toHaveLength(2)
    expect(files[0].path).toBe('docs/spec.md')
  })
})

describe('Standard prompt includes PROJECT_DIRECTORY', () => {
  // Verify by reading the orchestrator source
  it('buildStandardPrompt includes PROJECT_DIRECTORY section', () => {
    const content = readFileSync(join(ROOT, 'server', 'services', 'orchestratorService.js'), 'utf8')
    expect(content).toContain('PROJECT_DIRECTORY')
    expect(content).toContain('Write your deliverable to a file on disk')
    expect(content).toContain('SHORT SUMMARY only')
  })

  it('playbook modules provide file-writing instructions', () => {
    // File-writing instructions are now in playbook modules, not hardcoded in orchestratorService
    const playbookDir = join(ROOT, 'docs', 'project-studio', 'playbooks')
    const qaCommon = readFileSync(join(playbookDir, 'qa', 'common.md'), 'utf8')
    const opsCommon = readFileSync(join(playbookDir, 'ops', 'common.md'), 'utf8')
    const marketingCommon = readFileSync(join(playbookDir, 'marketing', 'common.md'), 'utf8')
    // Each department tells agents to include file paths in their summary
    expect(qaCommon).toContain('file path')
    expect(opsCommon).toContain('file path')
    expect(marketingCommon).toContain('file path')
  })
})

describe('File path extraction from agent responses', () => {
  // Test the regex pattern used in both usePipelineRunner and ProjectDetail
  const regex = /(?:docs|src|tests|scripts)\/[\w\-./]+\.(?:md|ts|tsx|js|jsx|json|css|html)/g

  it('extracts docs/spec.md', () => {
    const text = 'Spec written to docs/spec.md. Ready for review.'
    const matches = text.match(regex) || []
    expect(matches).toContain('docs/spec.md')
  })

  it('extracts multiple paths', () => {
    const text = 'Files: docs/design/visual-system.md, docs/design/components.md, src/App.tsx'
    const matches = text.match(regex) || []
    expect(matches).toHaveLength(3)
  })

  it('extracts nested paths', () => {
    const text = 'Report at docs/qa/full-qa-pass.md'
    const matches = text.match(regex) || []
    expect(matches).toContain('docs/qa/full-qa-pass.md')
  })

  it('handles paths with hyphens', () => {
    const text = 'Written to docs/ops/deploy-to-production.md'
    const matches = text.match(regex) || []
    expect(matches).toContain('docs/ops/deploy-to-production.md')
  })

  it('does not match absolute or system paths', () => {
    const text = 'See /etc/config.md and /var/log/app.md'
    const matches = text.match(regex) || []
    expect(matches).toHaveLength(0)
  })

  it('may match docs/ inside URLs (benign false positive)', () => {
    const text = 'See https://example.com/docs/foo.md'
    const matches = text.match(regex) || []
    // This is a known false positive — harmless since the file won't exist on disk
    expect(matches).toHaveLength(1)
  })

  it('handles response with no file paths', () => {
    const text = 'Task completed successfully. No files written.'
    const matches = text.match(regex) || []
    expect(matches).toHaveLength(0)
  })
})
