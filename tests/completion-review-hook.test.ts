/**
 * Slice 06 — completion-review hook tests.
 *
 * Covers:
 *   - renderReport appends the review offer by default
 *   - renderReport omits the offer when includeOffer=false
 *   - generateCompletionReport logs COMPLETION_REVIEW_OFFERED audit
 *   - idempotency: re-running generateCompletionReport doesn't double-post
 *     the offer audit (piggybacks on the existing PROJECT_COMPLETED guard)
 *   - shouldIncludeReviewOffer returns true when dedup window is 0
 *   - shouldIncludeReviewOffer returns false when a cadence review
 *     fired within the window
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let completionReport: any
let settings: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-completion-review-'))
  const dbPath = join(tmpDir, 'test.db')
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(dbPath, MIGRATIONS_DIR)
  completionReport = await import('../server/services/dex/completionReportService.js')
  settings = await import('../server/services/dex/settingsService.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare("DELETE FROM audit_log WHERE event_type IN ('PROJECT_COMPLETED', 'COMPLETION_REVIEW_OFFERED', 'REVIEW_PROJECT_CADENCE_FIRED')").run()
  db.prepare('DELETE FROM dex_messages').run()
  db.prepare('DELETE FROM dex_sessions').run()
  db.prepare('DELETE FROM projects').run()
  db.prepare(
    `INSERT INTO projects (id, name, stage, status, published_url)
     VALUES ('pHook', 'Hook Project', 'maintain', 'active', 'https://example.invalid')`,
  ).run()
  settings.set('completion_review_cadence_dedup_hours', 0)
})

describe('renderReport — review offer', () => {
  const project = { id: 'x', name: 'X', stage: 'maintain', total_cost_usd: 1.5, published_url: null, path: null }
  const stats = {
    totalTasks: 2, completedTasks: 2, manualCount: 0, orchestratedCount: 2,
    engineDist: {}, tierDist: { 1: 0, 2: 0, 3: 0 }, vetoCount: 0, overrideCount: 0,
    totalCost: 1.5, perTask: [], openProposals: [],
  }

  it('appends the offer by default', () => {
    const body = completionReport.__test__.renderReport(project, stats)
    expect(body).toMatch(/Want me to review what we built/)
    expect(body).toMatch(/project review/i)
    expect(body).toMatch(/Reply `yes`/)
  })

  it('omits the offer when includeOffer=false', () => {
    const body = completionReport.__test__.renderReport(project, stats, { includeOffer: false })
    expect(body).not.toMatch(/Want me to review/)
  })

  it('interpolates the expiry window from expiryHours (24 → hours)', () => {
    const body = completionReport.__test__.renderReport(project, stats, { expiryHours: 24 })
    expect(body).toMatch(/within 24 hours/)
  })

  it('formats the expiry window as days when >= 48 hours', () => {
    const body = completionReport.__test__.renderReport(project, stats, { expiryHours: 72 })
    expect(body).toMatch(/within 3 days/)
    expect(body).not.toMatch(/72 hours/)
  })

  it('handles singular / plural cleanly', () => {
    const oneHour = completionReport.__test__.renderReport(project, stats, { expiryHours: 1 })
    expect(oneHour).toMatch(/within 1 hour\b/)
    const oneDay = completionReport.__test__.renderReport(project, stats, { expiryHours: 48 })
    expect(oneDay).toMatch(/within 2 days/)
  })

  it('generateCompletionReport uses the live expiry setting in the body', () => {
    settings.set('completion_review_expiry_hours', 72)
    completionReport.generateCompletionReport('pHook')
    const body = sqlite.getDb().prepare(
      `SELECT body FROM dex_messages WHERE session_id IN
        (SELECT id FROM dex_sessions WHERE project_id = 'pHook')
        ORDER BY created_at DESC LIMIT 1`,
    ).get()
    expect(body?.body).toMatch(/within 3 days/)
    settings.set('completion_review_expiry_hours', 24)
  })
})

describe('shouldIncludeReviewOffer', () => {
  it('returns true when cadence dedup is 0 (disabled)', () => {
    settings.set('completion_review_cadence_dedup_hours', 0)
    expect(completionReport.__test__.shouldIncludeReviewOffer('pHook')).toBe(true)
  })

  it('returns true when cadence dedup > 0 but no recent cadence audit', () => {
    settings.set('completion_review_cadence_dedup_hours', 72)
    expect(completionReport.__test__.shouldIncludeReviewOffer('pHook')).toBe(true)
  })

  it('returns false when a cadence review fired within the dedup window', () => {
    settings.set('completion_review_cadence_dedup_hours', 72)
    const recentIso = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString() // 12h ago
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'REVIEW_PROJECT_CADENCE_FIRED', 'project', 'pHook', 'pHook', 'cadence ran', ?, 'dex')`,
    ).run('test-cadence', recentIso)
    expect(completionReport.__test__.shouldIncludeReviewOffer('pHook')).toBe(false)
  })

  it('returns true when the cadence audit is outside the dedup window', () => {
    settings.set('completion_review_cadence_dedup_hours', 72)
    const oldIso = new Date(Date.now() - 100 * 60 * 60 * 1000).toISOString()
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'REVIEW_PROJECT_CADENCE_FIRED', 'project', 'pHook', 'pHook', 'old cadence', ?, 'dex')`,
    ).run('test-cadence-old', oldIso)
    expect(completionReport.__test__.shouldIncludeReviewOffer('pHook')).toBe(true)
  })
})

describe('getPendingCompletionReview', () => {
  it('returns null when no COMPLETION_REVIEW_OFFERED audit exists', () => {
    const r = completionReport.getPendingCompletionReview('pHook')
    expect(r).toBeNull()
  })

  it('returns the project+timestamp when offered within the expiry window', () => {
    completionReport.generateCompletionReport('pHook')
    const r = completionReport.getPendingCompletionReview('pHook')
    expect(r).not.toBeNull()
    expect(r.project_id).toBe('pHook')
    expect(typeof r.offered_at).toBe('string')
  })

  it('returns null when the offer is older than the expiry window', () => {
    settings.set('completion_review_expiry_hours', 1)
    const oldIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'COMPLETION_REVIEW_OFFERED', 'project', 'pHook', 'pHook', 'old offer', ?, 'dex')`,
    ).run('old-offer', oldIso)
    const r = completionReport.getPendingCompletionReview('pHook')
    expect(r).toBeNull()
    settings.set('completion_review_expiry_hours', 24)
  })

  it('returns the most recent offer when multiple exist within window', () => {
    const ts1 = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const ts2 = new Date(Date.now() - 30 * 60 * 1000).toISOString()
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'COMPLETION_REVIEW_OFFERED', 'project', 'pHook', 'pHook', 'first', ?, 'dex')`,
    ).run('first', ts1)
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'COMPLETION_REVIEW_OFFERED', 'project', 'pHook', 'pHook', 'second', ?, 'dex')`,
    ).run('second', ts2)
    const r = completionReport.getPendingCompletionReview('pHook')
    expect(r?.offered_at).toBe(ts2)
  })
})

describe('generateCompletionReport — offer audit', () => {
  it('logs COMPLETION_REVIEW_OFFERED on first run', () => {
    const result = completionReport.generateCompletionReport('pHook')
    expect(result.status).toBe('posted')
    expect(result.offerIncluded).toBe(true)
    const row = sqlite.getDb().prepare(
      "SELECT id FROM audit_log WHERE event_type = 'COMPLETION_REVIEW_OFFERED' AND project_id = 'pHook'",
    ).get()
    expect(row).toBeTruthy()
  })

  it('is idempotent — second run does not double-post the offer audit', () => {
    completionReport.generateCompletionReport('pHook')
    const second = completionReport.generateCompletionReport('pHook')
    expect(second.status).toBe('skipped')
    expect(second.reason).toBe('already_posted')
    const count = sqlite.getDb().prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE event_type = 'COMPLETION_REVIEW_OFFERED' AND project_id = 'pHook'",
    ).get()
    expect(count.n).toBe(1)
  })

  it('does not log the offer audit when cadence dedup suppresses the offer', () => {
    settings.set('completion_review_cadence_dedup_hours', 72)
    const recent = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString()
    sqlite.getDb().prepare(
      `INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, created_at, actor)
       VALUES (?, 'REVIEW_PROJECT_CADENCE_FIRED', 'project', 'pHook', 'pHook', 'cadence ran', ?, 'dex')`,
    ).run('cad-1', recent)

    const result = completionReport.generateCompletionReport('pHook')
    expect(result.offerIncluded).toBe(false)
    const offer = sqlite.getDb().prepare(
      "SELECT id FROM audit_log WHERE event_type = 'COMPLETION_REVIEW_OFFERED' AND project_id = 'pHook'",
    ).get()
    expect(offer).toBeFalsy()
    // PROJECT_COMPLETED audit should still be logged
    const completed = sqlite.getDb().prepare(
      "SELECT id FROM audit_log WHERE event_type = 'PROJECT_COMPLETED' AND project_id = 'pHook'",
    ).get()
    expect(completed).toBeTruthy()
  })
})
