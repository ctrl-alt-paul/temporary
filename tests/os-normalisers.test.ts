/**
 * Engine + source normaliser tests — Phase 3 Task 02.
 * Per-engine and per-source coverage plus idempotency assertions.
 *
 * The normalisers are pure-ish — they take legacy DTOs as plain objects
 * and persist via osEvidenceService. Tests construct the DTOs directly
 * rather than coupling to legacy table queries.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import fs from 'node:fs'
import os from 'node:os'

const ROOT = join(__dirname, '..')
const MIGRATIONS_DIR = join(ROOT, 'server', 'db', 'migrations')

let normalisers: typeof import('../server/services/osNormalisers/index.js')
let evidence: typeof import('../server/services/osEvidenceService.js')
let storage: typeof import('../server/services/osArtifactStorage.js')
let db: any
let artifactRoot: string

beforeAll(async () => {
  artifactRoot = fs.mkdtempSync(join(os.tmpdir(), 'os-normalisers-'))
  process.env.OS_ARTIFACTS_DIR = artifactRoot

  const sqlite = await import('../server/db/sqlite.js')
  const tmpPath = join('/tmp', `os-normalisers-test-${Date.now()}.db`)
  db = sqlite.initDb(tmpPath, MIGRATIONS_DIR)
  normalisers = await import('../server/services/osNormalisers/index.js')
  evidence = await import('../server/services/osEvidenceService.js')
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

function findArtifactType(attemptId: string, type: string) {
  return evidence.findArtifactsByType(attemptId, type as any)
}

// ─── OpenClaw ───────────────────────────────────────────────────────────────

describe('openclawNormaliser', () => {
  const sample = {
    id: 'tra-oc-1',
    task_id: 'task-1',
    project_id: 'proj-1',
    department_id: 'engineering',
    stage: 'build',
    session_key: 'oc:agent-abc',
    status: 'success',
    started_at: '2026-04-01T10:00:00Z',
    finished_at: '2026-04-01T10:05:00Z',
    cost_usd: 0.42,
    model_used: 'sonnet-4-5',
    result_text: 'all done',
    files_json: '[{"path":"a.js","action":"write"}]',
    validation_json: '{"passed":true}',
  }

  it('creates a canonical attempt with engine_type=openclaw', () => {
    const { attempt } = normalisers.normaliseOpenClawAttempt(sample)
    expect(attempt.source_type).toBe('task')
    expect(attempt.source_id).toBe('tra-oc-1')
    expect(attempt.engine_type).toBe('openclaw')
    expect(attempt.session_ref).toBe('oc:agent-abc')
    expect(attempt.status).toBe('completed')
    expect(attempt.cost_usd).toBeCloseTo(0.42)
  })

  it('emits cost_record, session_transcript (ref), final_message, file_manifest, validation_result', () => {
    const { attempt } = normalisers.normaliseOpenClawAttempt(sample)
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual([
      'cost_record', 'file_manifest', 'final_message', 'session_transcript', 'validation_result',
    ])
    const transcript = findArtifactType(attempt.id, 'session_transcript')[0]
    expect(transcript.storage_type).toBe('ref')
    expect(transcript.path_or_ref).toBe('oc:agent-abc')
  })

  it('accepts agent:main:dept-… orchestrator session keys (no prefix sniffing)', () => {
    const sk = 'agent:main:dept-design:proj-p1:task-t1:run-deadbeef'
    const { attempt } = normalisers.normaliseOpenClawAttempt({
      ...sample, id: 'leg-agent-key', session_key: sk,
    })
    expect(attempt.session_ref).toBe(sk)
    expect(attempt.engine_type).toBe('openclaw')
  })

  it('is idempotent (re-run produces no duplicates)', () => {
    normalisers.normaliseOpenClawAttempt(sample)
    normalisers.normaliseOpenClawAttempt(sample)
    expect(evidence.findAttemptsForSource('task', 'tra-oc-1').length).toBe(1)
    const attempt = evidence.findAttemptsForSource('task', 'tra-oc-1')[0]
    expect(evidence.listArtifacts(attempt.id).length).toBe(5)
  })
})

// ─── Claude CLI ─────────────────────────────────────────────────────────────

describe('claudeCliNormaliser', () => {
  const sample = {
    id: 'tra-cli-1',
    project_id: 'proj-1',
    session_key: 'cli:claude-code:sess-xyz',
    status: 'completed',
    finished_at: '2026-04-01T11:00:00Z',
    cost_usd: 0.18,
    model_used: 'sonnet-4-5',
    result_text: 'final output',
  }

  it('writes the JSONL transcript as a file artifact when content is provided', () => {
    const { attempt } = normalisers.normaliseClaudeCliAttempt(sample, {
      transcript_content: '{"line":1}\n{"line":2}',
      transcript_path: 'server/data/cli-logs/sess-xyz.jsonl',
    })
    const log = findArtifactType(attempt.id, 'jsonl_log')[0]
    expect(log.storage_type).toBe('file')
    expect(log.path_or_ref).toBe(`attempts/${attempt.id}/log.jsonl`)
    expect(storage.readArtifactFile(log.path_or_ref!)).toBe('{"line":1}\n{"line":2}')
  })

  it('falls back to ref pointer when only the transcript path is known', () => {
    const { attempt } = normalisers.normaliseClaudeCliAttempt(sample, {
      transcript_path: 'server/data/cli-logs/sess-xyz.jsonl',
    })
    const log = findArtifactType(attempt.id, 'jsonl_log')[0]
    expect(log.storage_type).toBe('ref')
    expect(log.path_or_ref).toBe('server/data/cli-logs/sess-xyz.jsonl')
  })

  it('still emits cost_record, session_transcript (ref), final_message', () => {
    const { attempt } = normalisers.normaliseClaudeCliAttempt(sample)
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['cost_record', 'final_message', 'session_transcript'])
  })

  it('rejects non-cli session_keys', () => {
    expect(() => normalisers.normaliseClaudeCliAttempt({
      ...sample, session_key: 'oc:agent',
    })).toThrow(/non-cli/)
  })

  it('is idempotent', () => {
    normalisers.normaliseClaudeCliAttempt(sample)
    normalisers.normaliseClaudeCliAttempt(sample)
    expect(evidence.findAttemptsForSource('task', 'tra-cli-1').length).toBe(1)
  })
})

// ─── Cursor (with documented gaps) ──────────────────────────────────────────

describe('cursorNormaliser', () => {
  const sample = {
    id: 'tra-cursor-1',
    project_id: 'proj-1',
    session_key: 'cli:cursor:abc',
    status: 'completed',
    finished_at: '2026-04-01T12:00:00Z',
    cost_usd: 0.05,
    model_used: 'cursor-default',
    result_text: 'cursor output',
  }

  it('emits ONLY cost_record and final_message (gaps are intentional)', () => {
    const { attempt, gaps } = normalisers.normaliseCursorAttempt(sample)
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['cost_record', 'final_message'])
    expect(gaps).toEqual(['session_transcript', 'jsonl_log'])
  })

  it('annotates gaps in artifact metadata so downstream tooling can flag incomplete evidence', () => {
    const { attempt } = normalisers.normaliseCursorAttempt(sample)
    const finalMsg = findArtifactType(attempt.id, 'final_message')[0]
    const meta = JSON.parse(finalMsg.metadata_json)
    expect(meta.gaps).toEqual(['session_transcript', 'jsonl_log'])
    expect(meta.notice).toContain('Cursor does not expose')
  })

  it('exposes CURSOR_KNOWN_GAPS as a stable export', () => {
    expect(normalisers.CURSOR_KNOWN_GAPS).toEqual(['session_transcript', 'jsonl_log'])
  })

  it('rejects non-cursor session_keys', () => {
    expect(() => normalisers.normaliseCursorAttempt({
      ...sample, session_key: 'cli:claude-code:x',
    })).toThrow(/non-cursor/)
  })

  it('is idempotent', () => {
    normalisers.normaliseCursorAttempt(sample)
    normalisers.normaliseCursorAttempt(sample)
    expect(evidence.findAttemptsForSource('task', 'tra-cursor-1').length).toBe(1)
  })
})

// ─── Scan + discovery ──────────────────────────────────────────────────────

describe('scanNormaliser', () => {
  it('normalises a scan_runs row into a scan attempt + search_results', () => {
    const { attempt } = normalisers.normaliseScanRun({
      id: 'scan-1',
      project_id: 'proj-1',
      profile_id: 'profile-1',
      profile_name: 'weekly-discovery',
      status: 'completed',
      cost_usd: 0.1,
      results_json: '[{"title":"hit"}]',
      finished_at: '2026-04-01T09:00:00Z',
    })
    expect(attempt.source_type).toBe('scan')
    expect(attempt.engine_type).toBe('system')
    expect(attempt.status).toBe('completed')
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['cost_record', 'search_results'])
  })

  it('normalises a validation_reports row into a validation_run attempt + validation_result', () => {
    const { attempt } = normalisers.normaliseValidationReport({
      id: 'vr-1',
      project_id: 'proj-1',
      status: 'completed',
      report_json: '{"verdict":"strong"}',
      cost_usd: 0.2,
      finished_at: '2026-04-01T09:00:00Z',
    })
    expect(attempt.source_type).toBe('validation_run')
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['cost_record', 'validation_result'])
  })

  it('normalises a proposal row using proposal:{id} as source_id', () => {
    const { attempt } = normalisers.normaliseProposal({
      id: 'p-1',
      project_id: 'proj-1',
      title: 'New tool',
      status: 'approved',
      evidence_json: '{"signals":3}',
      updated_at: '2026-04-01T09:30:00Z',
    })
    expect(attempt.source_id).toBe('proposal:p-1')
    expect(attempt.summary).toBe('New tool')
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['validation_result'])
  })

  it('all three scan normalisers are idempotent', () => {
    const scan = { id: 'scan-i', cost_usd: 0, status: 'completed' }
    const vr = { id: 'vr-i', cost_usd: 0, status: 'completed' }
    const prop = { id: 'p-i', status: 'approved' }
    normalisers.normaliseScanRun(scan)
    normalisers.normaliseScanRun(scan)
    normalisers.normaliseValidationReport(vr)
    normalisers.normaliseValidationReport(vr)
    normalisers.normaliseProposal(prop)
    normalisers.normaliseProposal(prop)
    expect(evidence.findAttemptsForSource('scan', 'scan-i').length).toBe(1)
    expect(evidence.findAttemptsForSource('validation_run', 'vr-i').length).toBe(1)
    expect(evidence.findAttemptsForSource('validation_run', 'proposal:p-i').length).toBe(1)
  })
})

// ─── Project chat ──────────────────────────────────────────────────────────

describe('projectChatNormaliser', () => {
  const session = {
    id: 'pcs-1',
    project_id: 'proj-1',
    title: 'Brainstorming features',
    cli_session_id: 'sess-abc',
    archived_at: '2026-04-01T13:00:00Z',
    cost_usd: 0.25,
  }
  const messages = [
    { id: 'm1', role: 'user',      content: 'add login',  created_at: '2026-04-01T12:55:00Z' },
    { id: 'm2', role: 'assistant', content: 'will do',    created_at: '2026-04-01T12:56:00Z' },
  ]
  const canvasItems = [
    { id: 'c1', section: 'proposed_tasks', action: 'add', content: '{"title":"login"}', applied_at: null },
  ]

  it('creates a project_chat attempt with claude-cli engine and session_ref', () => {
    const { attempt } = normalisers.normaliseProjectChatSession(session, messages, canvasItems)
    expect(attempt.source_type).toBe('project_chat')
    expect(attempt.engine_type).toBe('claude-cli')
    expect(attempt.session_ref).toBe('cli:claude-code:sess-abc')
    expect(attempt.status).toBe('completed')
  })

  it('emits session_transcript and parser_output artifacts', () => {
    const { attempt } = normalisers.normaliseProjectChatSession(session, messages, canvasItems)
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['parser_output', 'session_transcript'])

    const transcript = findArtifactType(attempt.id, 'session_transcript')[0]
    expect(JSON.parse(transcript.excerpt!).length).toBe(2)
  })

  it('omits parser_output when no canvas items provided', () => {
    const { attempt } = normalisers.normaliseProjectChatSession(session, messages, [])
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type)
    expect(types).not.toContain('parser_output')
  })

  it('is idempotent', () => {
    normalisers.normaliseProjectChatSession(session, messages, canvasItems)
    normalisers.normaliseProjectChatSession(session, messages, canvasItems)
    expect(evidence.findAttemptsForSource('project_chat', 'pcs-1').length).toBe(1)
  })
})

// ─── Scheduled job ─────────────────────────────────────────────────────────

describe('scheduledJobNormaliser', () => {
  const log = {
    id: 'jrl-1',
    job_id: 'job-1',
    status: 'completed',
    started_at: '2026-04-01T08:00:00Z',
    completed_at: '2026-04-01T08:01:00Z',
    duration_sec: 60,
    actual_cost_usd: 0.05,
    model_used: 'haiku',
    result_summary: 'job ok',
  }

  it('creates a scheduled_job attempt with cost_record + stdout_log (db) when no stdout_content', () => {
    const { attempt } = normalisers.normaliseScheduledJobRun(log)
    expect(attempt.source_type).toBe('scheduled_job')
    expect(attempt.engine_type).toBe('system')
    expect(attempt.session_ref).toBe('job-1')
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type).sort()
    expect(types).toEqual(['cost_record', 'stdout_log'])
    expect(findArtifactType(attempt.id, 'stdout_log')[0].storage_type).toBe('db')
  })

  it('writes stdout to filesystem when stdout_content is supplied', () => {
    const { attempt } = normalisers.normaliseScheduledJobRun(log, {
      stdout_content: 'long log body\n'.repeat(100),
    })
    const stdout = findArtifactType(attempt.id, 'stdout_log')[0]
    expect(stdout.storage_type).toBe('file')
    expect(storage.artifactFileExists(stdout.path_or_ref!)).toBe(true)
  })

  it('is idempotent', () => {
    normalisers.normaliseScheduledJobRun(log)
    normalisers.normaliseScheduledJobRun(log)
    expect(evidence.findAttemptsForSource('scheduled_job', 'jrl-1').length).toBe(1)
  })
})

// ─── Manual work ───────────────────────────────────────────────────────────

describe('manualWorkNormaliser', () => {
  const sample = {
    id: 'manual:abc123',
    project_id: 'proj-1',
    commit_sha: 'abc123',
    commit_message: 'tweak readme',
    author: 'paul',
    committed_at: '2026-04-01T07:00:00Z',
    diff: 'diff --git a/README.md b/README.md\n+hello',
  }

  it('creates a manual_work attempt with engine_type=manual and a git_diff file artifact', () => {
    const { attempt } = normalisers.normaliseManualWork(sample)
    expect(attempt.source_type).toBe('manual_work')
    expect(attempt.engine_type).toBe('manual')
    expect(attempt.status).toBe('completed')
    expect(attempt.session_ref).toBe('abc123')

    const diff = findArtifactType(attempt.id, 'git_diff')[0]
    expect(diff.storage_type).toBe('file')
    expect(diff.path_or_ref).toBe(`attempts/${attempt.id}/diff.patch`)
    expect(storage.readArtifactFile(diff.path_or_ref!)).toContain('+hello')
  })

  it('skips git_diff artifact when no diff body is supplied', () => {
    const { attempt } = normalisers.normaliseManualWork({
      ...sample, id: 'manual:nodiff', diff: undefined,
    })
    const types = evidence.listArtifacts(attempt.id).map((a: any) => a.artifact_type)
    expect(types).not.toContain('git_diff')
  })

  it('is idempotent', () => {
    normalisers.normaliseManualWork(sample)
    normalisers.normaliseManualWork(sample)
    expect(evidence.findAttemptsForSource('manual_work', 'manual:abc123').length).toBe(1)
  })
})

// ─── Cross-cutting: idempotency helper ─────────────────────────────────────

describe('idempotency helper', () => {
  it('findOrCreateAttempt returns existing row without modifying it by default', () => {
    const a1 = normalisers.findOrCreateAttempt('task', 'sid-1', {
      project_id: 'p1', engine_type: 'openclaw',
    })
    const a2 = normalisers.findOrCreateAttempt('task', 'sid-1', {
      project_id: 'p1', engine_type: 'openclaw', summary: 'changed',
    })
    expect(a2.id).toBe(a1.id)
    expect(a2.summary).toBeNull() // not merged
  })

  it('findOrCreateAttempt with merge:true propagates finished_at and other mutable fields', () => {
    const a = normalisers.findOrCreateAttempt('task', 'sid-merge', { engine_type: 'openclaw' })
    const merged = normalisers.findOrCreateAttempt('task', 'sid-merge', {
      engine_type: 'openclaw',
      summary: 'now finished',
      cost_usd: 0.42,
      finished_at: '2026-04-01T12:34:56Z',
    }, { merge: true })
    expect(merged.id).toBe(a.id)
    expect(merged.summary).toBe('now finished')
    expect(merged.cost_usd).toBeCloseTo(0.42)
    expect(merged.finished_at).toBe('2026-04-01T12:34:56Z')
  })

  it('findOrCreateArtifact does not duplicate by (attempt_id, artifact_type)', () => {
    const a = normalisers.findOrCreateAttempt('task', 'sid-2', { engine_type: 'openclaw' })
    const r1 = normalisers.findOrCreateArtifact(a.id, {
      artifact_type: 'cost_record', storage_type: 'db', content: '{"x":1}',
    })
    const r2 = normalisers.findOrCreateArtifact(a.id, {
      artifact_type: 'cost_record', storage_type: 'db', content: '{"x":2}',
    })
    expect(r1.action).toBe('created')
    expect(r2.action).toBe('skipped')
    expect(r2.artifact.id).toBe(r1.artifact.id)
  })
})
