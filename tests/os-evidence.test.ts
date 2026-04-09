/**
 * OS evidence layer tests — Phase 3 Task 01.
 * Covers migration 039, attempt + artifact repo CRUD, lifecycle service,
 * filesystem-backed artifact persistence, evidence survival on rejection,
 * and cascade-delete on attempt removal.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import fs from 'node:fs'
import os from 'node:os'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let evidence: typeof import('../server/services/osEvidenceService.js')
let attemptRepo: typeof import('../server/repos/osAttemptRepo.js')
let artifactRepo: typeof import('../server/repos/osArtifactRepo.js')
let storage: typeof import('../server/services/osArtifactStorage.js')
let db: any
let artifactRoot: string

beforeAll(async () => {
  artifactRoot = fs.mkdtempSync(join(os.tmpdir(), 'os-artifacts-test-'))
  process.env.OS_ARTIFACTS_DIR = artifactRoot

  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-evidence-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  evidence = await import('../server/services/osEvidenceService.js')
  attemptRepo = await import('../server/repos/osAttemptRepo.js')
  artifactRepo = await import('../server/repos/osArtifactRepo.js')
  storage = await import('../server/services/osArtifactStorage.js')
})

afterAll(async () => {
  const sqlite = await import('../server/db/sqlite.js')
  sqlite.closeDb()
  fs.rmSync(artifactRoot, { recursive: true, force: true })
  delete process.env.OS_ARTIFACTS_DIR
})

beforeEach(() => {
  db.exec('DELETE FROM os_artifacts')
  db.exec('DELETE FROM os_attempts')
})

const SOURCE_TYPES = [
  'task', 'validation_run', 'project_chat', 'idea_chat', 'scan',
  'manual_work', 'gate_review', 'scheduled_job',
]

// ─── Migration ──────────────────────────────────────────────────────────────

describe('migration 039 — os_attempts + os_artifacts', () => {
  it('creates both tables', () => {
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('os_attempts','os_artifacts') ORDER BY name"
    ).all().map((r: any) => r.name)
    expect(tables).toEqual(['os_artifacts', 'os_attempts'])
  })

  it('rejects invalid source_type via CHECK constraint', () => {
    expect(() =>
      db.prepare(
        "INSERT INTO os_attempts (id, source_type, status) VALUES ('x', 'made_up', 'running')"
      ).run()
    ).toThrow()
  })

  it('rejects invalid storage_type via CHECK constraint', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    expect(() =>
      db.prepare(
        "INSERT INTO os_artifacts (id, attempt_id, artifact_type, storage_type) VALUES ('x', ?, 'stdout_log', 'made_up')"
      ).run(a.id)
    ).toThrow()
  })
})

// ─── startAttempt across all 8 source types ───────────────────────────────

describe('osEvidenceService.startAttempt', () => {
  it.each(SOURCE_TYPES)('creates an attempt for source_type=%s', (sourceType) => {
    const a = evidence.startAttempt({
      source_type: sourceType as any,
      source_id: 'src-1',
      project_id: 'proj-1',
      department_id: 'engineering',
      stage: 'build',
      engine_type: 'claude-cli',
      engine_name: 'claude code',
      model_used: 'sonnet-4-5',
    })
    expect(a.id).toBeTruthy()
    expect(a.source_type).toBe(sourceType)
    expect(a.status).toBe('running')
    expect(a.started_at).toBeTruthy()
    expect(a.finished_at).toBeNull()
    expect(a.cost_usd).toBe(0)
  })

  it('rejects invalid source_type', () => {
    expect(() => evidence.startAttempt({ source_type: 'made_up' as any }))
      .toThrow(/source_type/)
  })

  it('rejects invalid engine_type', () => {
    expect(() => evidence.startAttempt({
      source_type: 'task', engine_type: 'made_up' as any,
    })).toThrow(/engine_type/)
  })
})

// ─── attempt lifecycle ─────────────────────────────────────────────────────

describe('attempt lifecycle', () => {
  it('completeAttempt sets status, finished_at, summary, cost', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const done = evidence.completeAttempt(a.id, {
      summary: 'all good', cost_usd: 0.123,
    })
    expect(done.status).toBe('completed')
    expect(done.finished_at).toBeTruthy()
    expect(done.summary).toBe('all good')
    expect(done.cost_usd).toBeCloseTo(0.123)
  })

  it('failAttempt records failure_reason', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const failed = evidence.failAttempt(a.id, { failure_reason: 'parser error' })
    expect(failed.status).toBe('failed')
    expect(failed.failure_reason).toBe('parser error')
  })

  it('cancelAttempt and markPartial set the right terminal statuses', () => {
    const a1 = evidence.startAttempt({ source_type: 'task' })
    expect(evidence.cancelAttempt(a1.id).status).toBe('cancelled')
    const a2 = evidence.startAttempt({ source_type: 'validation_run' })
    expect(evidence.markPartial(a2.id, { summary: 'partial' }).status).toBe('partial')
  })

  it('rejects a terminal-state flip (completed → failed) to protect canonical evidence', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    evidence.completeAttempt(a.id, { summary: 'ok' })
    expect(() => evidence.failAttempt(a.id, { failure_reason: 'late error' }))
      .toThrow(/already in terminal status 'completed'/)
    // Original row is untouched
    expect(evidence.getAttempt(a.id).status).toBe('completed')
    expect(evidence.getAttempt(a.id).failure_reason).toBeNull()
  })

  it('allows idempotent re-call of the same terminal status (e.g. retrying caller)', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    evidence.completeAttempt(a.id, { summary: 'ok', cost_usd: 0.1 })
    const second = evidence.completeAttempt(a.id, { summary: 'ok again', cost_usd: 0.2 })
    expect(second.status).toBe('completed')
    expect(second.summary).toBe('ok again') // updated
    expect(second.cost_usd).toBeCloseTo(0.2)
  })

  it('updateAttempt patches mutable fields without changing status', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const updated = evidence.updateAttempt(a.id, {
      summary: 'mid-flight update', model_used: 'opus-4-6',
    })
    expect(updated.status).toBe('running')
    expect(updated.summary).toBe('mid-flight update')
    expect(updated.model_used).toBe('opus-4-6')
  })

  it('getAttempt throws NotFoundError for unknown id', () => {
    expect(() => evidence.getAttempt('nope')).toThrow(/not found/)
  })
})

// ─── attempt query ─────────────────────────────────────────────────────────

describe('attempt queries', () => {
  it('listAttempts filters by source/project/engine/status', () => {
    evidence.startAttempt({ source_type: 'task',  project_id: 'p1', engine_type: 'claude-cli' })
    evidence.startAttempt({ source_type: 'task',  project_id: 'p2', engine_type: 'cursor' })
    evidence.startAttempt({ source_type: 'scan',  project_id: 'p1', engine_type: 'claude-cli' })

    expect(evidence.listAttempts({ project_id: 'p1' }).length).toBe(2)
    expect(evidence.listAttempts({ engine_type: 'cursor' }).length).toBe(1)
    expect(evidence.listAttempts({ source_type: 'scan' }).length).toBe(1)
    expect(evidence.listAttempts({ status: 'running' }).length).toBe(3)
  })

  it('findAttemptsForSource scopes by (source_type, source_id)', () => {
    evidence.startAttempt({ source_type: 'task', source_id: 'task-A' })
    evidence.startAttempt({ source_type: 'task', source_id: 'task-A' })
    evidence.startAttempt({ source_type: 'task', source_id: 'task-B' })
    expect(evidence.findAttemptsForSource('task', 'task-A').length).toBe(2)
    expect(evidence.findAttemptsForSource('task', 'task-B').length).toBe(1)
  })
})

// ─── attachArtifact: db storage ─────────────────────────────────────────────

describe('attachArtifact storage_type=db', () => {
  it('stores excerpt only, no file', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'final_message',
      storage_type: 'db',
      content: 'short body',
    })
    expect(art.storage_type).toBe('db')
    expect(art.path_or_ref).toBeNull()
    expect(art.excerpt).toBe('short body')
  })

  it('truncates excerpt at 500 chars + ellipsis for long bodies', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'final_message',
      storage_type: 'db',
      content: 'x'.repeat(600),
    })
    expect(art.excerpt!.length).toBe(501)
    expect(art.excerpt!.endsWith('…')).toBe(true)
  })
})

// ─── attachArtifact: file storage ───────────────────────────────────────────

describe('attachArtifact storage_type=file', () => {
  it('writes file under attempt directory and stores relative path', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'session_transcript',
      storage_type: 'file',
      content: '{"line":1}\n{"line":2}',
    })
    expect(art.path_or_ref).toBe(`attempts/${a.id}/transcript.jsonl`)
    expect(storage.artifactFileExists(art.path_or_ref!)).toBe(true)
    expect(storage.readArtifactFile(art.path_or_ref!)).toBe('{"line":1}\n{"line":2}')
  })

  it('uses default filename per artifact_type', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const diff = evidence.attachArtifact(a.id, {
      artifact_type: 'git_diff', storage_type: 'file', content: 'diff --git ...',
    })
    expect(diff.path_or_ref!.endsWith('/diff.patch')).toBe(true)

    const report = evidence.attachArtifact(a.id, {
      artifact_type: 'test_report', storage_type: 'file', content: '{}',
    })
    expect(report.path_or_ref!.endsWith('/reports/test.json')).toBe(true)
  })

  it('honours custom filename override', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log',
      storage_type: 'file',
      content: 'hello',
      filename: 'custom.log',
    })
    expect(art.path_or_ref!.endsWith('/custom.log')).toBe(true)
  })

  it('rejects path traversal in filename', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    expect(() => evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log',
      storage_type: 'file',
      content: 'x',
      filename: '../escape.log',
    })).toThrow(/unsafe/)
  })

  it('throws when content is missing for file storage', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    expect(() => evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log', storage_type: 'file',
    })).toThrow(/content/)
  })
})

// ─── attachArtifact: ref storage ────────────────────────────────────────────

describe('attachArtifact storage_type=ref', () => {
  it('stores opaque pointer without writing a file', () => {
    const a = evidence.startAttempt({ source_type: 'task', engine_type: 'openclaw' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'session_transcript',
      storage_type: 'ref',
      path_or_ref: 'oc:agent-123',
    })
    expect(art.path_or_ref).toBe('oc:agent-123')
    expect(storage.artifactFileExists(`attempts/${a.id}/transcript.jsonl`)).toBe(false)
  })

  it('throws when path_or_ref is missing for ref storage', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    expect(() => evidence.attachArtifact(a.id, {
      artifact_type: 'session_transcript', storage_type: 'ref',
    })).toThrow(/path_or_ref/)
  })
})

// ─── artifact lookups ──────────────────────────────────────────────────────

describe('artifact lookups', () => {
  it('listArtifacts returns all artifacts for an attempt', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    evidence.attachArtifact(a.id, { artifact_type: 'stdout_log', storage_type: 'db', content: 'a' })
    evidence.attachArtifact(a.id, { artifact_type: 'stderr_log', storage_type: 'db', content: 'b' })
    expect(evidence.listArtifacts(a.id).length).toBe(2)
  })

  it('findArtifactsByType filters by type', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    evidence.attachArtifact(a.id, { artifact_type: 'stdout_log', storage_type: 'db', content: 'a' })
    evidence.attachArtifact(a.id, { artifact_type: 'stderr_log', storage_type: 'db', content: 'b' })
    const stdout = evidence.findArtifactsByType(a.id, 'stdout_log')
    expect(stdout.length).toBe(1)
    expect(stdout[0].excerpt).toBe('a')
  })

  it('readArtifactContent returns the file body for file storage', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log', storage_type: 'file', content: 'log line\n',
    })
    expect(evidence.readArtifactContent(art.id)).toBe('log line\n')
  })

  it('readArtifactContent throws for db artifacts', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    const art = evidence.attachArtifact(a.id, {
      artifact_type: 'final_message', storage_type: 'db', content: 'x',
    })
    expect(() => evidence.readArtifactContent(art.id)).toThrow(/not file-backed/)
  })
})

// ─── evidence survival on reset/reject ─────────────────────────────────────

describe('evidence survival', () => {
  it('attempts are not FK-bound to tasks/deliverables — reset of source data leaves attempts intact', () => {
    // Simulate task workflow
    const a = evidence.startAttempt({
      source_type: 'task', source_id: 'task-XYZ', project_id: 'proj-1',
    })
    evidence.completeAttempt(a.id, { summary: 'done' })
    evidence.attachArtifact(a.id, {
      artifact_type: 'git_diff', storage_type: 'file', content: 'diff body',
    })

    // "Task gets rejected and its row deleted" — there's no FK from os_attempts
    // to tasks, so the canonical evidence row survives.
    expect(attemptRepo.findById(a.id)).toBeTruthy()
    expect(artifactRepo.findByAttemptId(a.id).length).toBe(1)

    // Even after a follow-up attempt is created for the same task source,
    // the old attempt remains queryable.
    evidence.startAttempt({ source_type: 'task', source_id: 'task-XYZ' })
    expect(evidence.findAttemptsForSource('task', 'task-XYZ').length).toBe(2)
  })

  it('cascade deletes artifacts when an attempt is removed', () => {
    const a = evidence.startAttempt({ source_type: 'task' })
    evidence.attachArtifact(a.id, {
      artifact_type: 'stdout_log', storage_type: 'db', content: 'x',
    })
    expect(artifactRepo.findByAttemptId(a.id).length).toBe(1)
    attemptRepo.deleteById(a.id)
    expect(artifactRepo.findByAttemptId(a.id).length).toBe(0)
  })
})
