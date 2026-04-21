/**
 * L7 behavioural test: fileBrowserService.listProjectDocsFolder lists
 * markdown reports under a project's docs/<folder>/ with correct sort
 * order, safe defaults for missing folders, and rejection for invalid
 * inputs.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let fileBrowser: any
let tmpRoot: string
let projectDir: string

const seconds = (offset: number) => Math.floor(Date.now() / 1000) + offset

beforeAll(async () => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'l7-docs-list-'))
  projectDir = join(tmpRoot, 'project')
  mkdirSync(projectDir, { recursive: true })
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpRoot, 'test.db'), MIGRATIONS_DIR)
  fileBrowser = await import('../server/services/fileBrowserService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
})

function seedProject(id: string, path: string | null = projectDir) {
  const db = sqlite.getDb()
  if (path === null) {
    db.prepare("INSERT INTO projects (id, name, stage, status) VALUES (?, ?, 'build', 'active')").run(id, id)
  } else {
    db.prepare("INSERT INTO projects (id, name, path, stage, status) VALUES (?, ?, ?, 'build', 'active')").run(id, id, path)
  }
}

function writeFixture(folder: string, filename: string, body = '# fixture', mtime?: number) {
  const dir = join(projectDir, 'docs', folder)
  mkdirSync(dir, { recursive: true })
  const full = join(dir, filename)
  writeFileSync(full, body, 'utf8')
  if (mtime != null) {
    utimesSync(full, mtime, mtime)
  }
  return full
}

function clearDocs() {
  const docs = join(projectDir, 'docs')
  if (existsSync(docs)) rmSync(docs, { recursive: true, force: true })
}

describe('listProjectDocsFolder — #009 (L7)', () => {
  beforeEach(() => {
    clearDocs()
  })

  it('lists completion reports sorted by mtime DESC', () => {
    seedProject('p-l7-reports')
    writeFixture('reports', 'completion-old.md', '# old', seconds(-3600))
    writeFixture('reports', 'completion-new.md', '# new', seconds(-60))
    writeFixture('reports', 'completion-mid.md', '# mid', seconds(-1800))

    const files = fileBrowser.listProjectDocsFolder('p-l7-reports', 'reports')
    expect(files).not.toBeNull()
    expect(files.map((f: any) => f.name)).toEqual([
      'completion-new.md',
      'completion-mid.md',
      'completion-old.md',
    ])
    expect(files[0].path).toBe('docs/reports/completion-new.md')
    expect(typeof files[0].mtime).toBe('string')
  })

  it('lists QA rounds sorted by round number DESC', () => {
    seedProject('p-l7-qa')
    writeFixture('qa', 'round-1.md', '# r1')
    writeFixture('qa', 'round-3.md', '# r3')
    writeFixture('qa', 'round-2.md', '# r2')

    const files = fileBrowser.listProjectDocsFolder('p-l7-qa', 'qa')
    expect(files.map((f: any) => f.name)).toEqual([
      'round-3.md',
      'round-2.md',
      'round-1.md',
    ])
  })

  it('lists smoke-reports sorted by mtime DESC', () => {
    seedProject('p-l7-smoke')
    writeFixture('smoke-reports', 'e2e-smoke-a.md', 'a', seconds(-600))
    writeFixture('smoke-reports', 'e2e-smoke-b.md', 'b', seconds(-60))

    const files = fileBrowser.listProjectDocsFolder('p-l7-smoke', 'smoke-reports')
    expect(files.map((f: any) => f.name)).toEqual(['e2e-smoke-b.md', 'e2e-smoke-a.md'])
  })

  it('returns [] (not null) when the folder exists but is empty', () => {
    seedProject('p-l7-empty-folder')
    mkdirSync(join(projectDir, 'docs', 'reports'), { recursive: true })
    const files = fileBrowser.listProjectDocsFolder('p-l7-empty-folder', 'reports')
    expect(files).toEqual([])
  })

  it('returns [] (not null) when the docs folder is missing entirely', () => {
    seedProject('p-l7-no-docs')
    const files = fileBrowser.listProjectDocsFolder('p-l7-no-docs', 'reports')
    expect(files).toEqual([])
  })

  it('filters non-.md files out of the listing', () => {
    seedProject('p-l7-filter')
    writeFixture('reports', 'completion-a.md', 'md')
    writeFixture('reports', 'image.png', 'binary')
    writeFixture('reports', 'notes.txt', 'text')

    const files = fileBrowser.listProjectDocsFolder('p-l7-filter', 'reports')
    expect(files.map((f: any) => f.name)).toEqual(['completion-a.md'])
  })

  it('returns null for an invalid folder value', () => {
    seedProject('p-l7-invalid')
    expect(fileBrowser.listProjectDocsFolder('p-l7-invalid', 'random')).toBeNull()
    expect(fileBrowser.listProjectDocsFolder('p-l7-invalid', '../secrets')).toBeNull()
  })

  it('returns null when the project has no path', () => {
    seedProject('p-l7-nopath', null)
    expect(fileBrowser.listProjectDocsFolder('p-l7-nopath', 'reports')).toBeNull()
  })

  it('returns null when the project does not exist', () => {
    expect(fileBrowser.listProjectDocsFolder('p-l7-missing', 'reports')).toBeNull()
  })
})
