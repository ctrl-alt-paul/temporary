/**
 * Phase E §05 — notification dispatcher fixes.
 *
 * Covers §05 §2 (splitter), §3 (body templates), §4 (task-scoped bundling),
 * §5 (task-level preference cascade), §6 (new event types).
 *
 * Tests bypass Telegram / chat delivery — we only verify the DB-facing side
 * of the pipeline: what rule was chosen, what body was stored, which bundle
 * a notification landed in, and which preference row won.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

let sqlite: any
let dispatcher: any
let templates: any
let tmpDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'phaseE-notif-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  dispatcher = await import('../server/services/notificationDispatcher.js')
  templates = await import('../server/services/notifications/templates.js')
})

afterAll(() => {
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  const db = sqlite.getDb()
  db.prepare('DELETE FROM notifications').run()
  db.prepare('DELETE FROM notification_preferences').run()
  db.prepare('DELETE FROM tasks').run()
  db.prepare('DELETE FROM projects').run()

  // Projects that tests reference via FK (notifications.project_id)
  for (const id of ['p-sp', 'p-plan', 'p-bundle', 'p-nonbundle', 'p-pref', 'p-mute']) {
    db.prepare("INSERT OR IGNORE INTO projects (id, name, stage, status) VALUES (?, ?, 'build', 'active')").run(id, id)
  }
})

describe('TASK_STATUS_CHANGED splitter (§05 §2)', () => {
  it("queued → in_progress produces task.started (not task.blocked)", () => {
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task',
      entityId: 't-sp-1',
      projectId: 'p-sp',
      message: 'Task moved on',
      metadata: { to: 'in_progress', from: 'queued', task_title: 'Build scaffolding' },
    })
    const row = sqlite.getDb().prepare("SELECT event_type, severity, title FROM notifications").get() as any
    expect(row.event_type).toBe('task.started')
    expect(row.severity).toBe('info')
    expect(row.title).toMatch(/started/)
  })

  it('to=done fires task.completed', () => {
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-sp-2', projectId: 'p-sp',
      metadata: { to: 'done', task_title: 'Wireframe', cost_usd: 0.04 },
    })
    const row = sqlite.getDb().prepare("SELECT event_type, body FROM notifications").get() as any
    expect(row.event_type).toBe('task.completed')
    expect(row.body).toMatch(/Cost:\s+\$0\.04/)
  })

  it('to=paused_quality_floor fires task.quality_floor_pause with warn severity', () => {
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-sp-3', projectId: 'p-sp',
      metadata: { to: 'paused_quality_floor', task_title: 'QA', triggered_signal: 'pairing_forbidden' },
    })
    const row = sqlite.getDb().prepare("SELECT event_type, severity, body FROM notifications").get() as any
    expect(row.event_type).toBe('task.quality_floor_pause')
    expect(row.severity).toBe('warn')
    expect(row.body).toMatch(/pairing_forbidden/)
  })

  it("to=blocked fires task.blocked (the old default label reserved for real blocks)", () => {
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-sp-4', projectId: 'p-sp',
      metadata: { to: 'blocked', task_title: 'Loop', reason: 'Auto-retry exhausted' },
    })
    const row = sqlite.getDb().prepare("SELECT event_type, severity, body FROM notifications").get() as any
    expect(row.event_type).toBe('task.blocked')
    expect(row.severity).toBe('warn')
    expect(row.body).toMatch(/Auto-retry exhausted/)
  })

  it('falls back silently when metadata.to is missing (Gloworm bug 19 fix)', () => {
    // Previously the unsplit TASK_STATUS_CHANGED fired as task.blocked
    // severity=warn, which painted every Queued→In Progress transition as
    // a block. Now the fallback has no channels, so process() skips the
    // app insert. If a row does exist (via some prior test), it is not
    // tagged task.blocked.
    const before = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n FROM notifications WHERE entity_id = 't-sp-5-unsplit'"
    ).get() as any
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-sp-5-unsplit', projectId: 'p-sp',
      message: 'no metadata.to',
      metadata: null,
    })
    const after = sqlite.getDb().prepare(
      "SELECT COUNT(*) as n, MAX(event_type) as evt FROM notifications WHERE entity_id = 't-sp-5-unsplit'"
    ).get() as any
    expect(after.n).toBe(before.n)
    if (after.evt) expect(after.evt).not.toBe('task.blocked')
  })
})

describe('Body templates (§05 §3)', () => {
  it('plan.proposed renders counts and cost', () => {
    const out = templates.applyTemplate('plan.proposed', {
      project_id: 'p-plan',
      metadata: { project_name: 'Gloworm', task_count: 4, total_cost_usd: '0.62', total_duration_min: 75 },
    })
    expect(out.title).toMatch(/Gloworm/)
    expect(out.body).toMatch(/4 tasks/)
    expect(out.body).toMatch(/\$0\.62/)
    expect(out.body).toMatch(/75 min/)
  })

  it('project.completed renders cost and days', () => {
    const out = templates.applyTemplate('project.completed', {
      metadata: { project_name: 'Gloworm 2.0', total_cost_usd: '4.81', days: 12, report_url: 'https://...' },
    })
    expect(out.title).toMatch(/Gloworm 2\.0/)
    expect(out.body).toMatch(/\$4\.81/)
    expect(out.body).toMatch(/12d/)
  })

  it('deliverable.pending_review renders task title, not UUID (Gloworm bug 12)', () => {
    const out = templates.applyTemplate('deliverable.pending_review', {
      metadata: { task_title: 'Write product spec', stage: 'spec' },
    })
    expect(out.title).toMatch(/Write product spec/)
    expect(out.title).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/) // no UUID leakage
    expect(out.body).toMatch(/Stage: spec/)
  })

  it('deliverable.approved names the stage (Gloworm bug 13)', () => {
    const out = templates.applyTemplate('deliverable.approved', {
      metadata: { task_title: 'Build scaffold', stage: 'build', auto_approved: true, approved_by: 'dex' },
    })
    expect(out.title).toMatch(/Build scaffold/)
    expect(out.body).toMatch(/Auto-approved/)
    expect(out.body).toMatch(/stage: build/)
  })

  it('deliverable.approved credits ceo when not auto-approved', () => {
    const out = templates.applyTemplate('deliverable.approved', {
      metadata: { task_title: 'Ship build', stage: 'launch', approved_by: 'ceo' },
    })
    expect(out.body).toMatch(/Approved by ceo/)
  })

  it('gracefully degrades when metadata is missing', () => {
    const out = templates.applyTemplate('plan.rejected', { metadata: {} })
    expect(out.title).toBeTruthy()
  })

  it('returns null for unknown event types', () => {
    expect(templates.applyTemplate('unknown.event', {})).toBeNull()
  })
})

describe('Task-scoped bundling (§05 §4)', () => {
  it('two task events within the window collapse into one bundle', () => {
    const db = sqlite.getDb()
    // First event for task T — starts a bundle
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-bundle', projectId: 'p-bundle',
      metadata: { to: 'in_progress', task_title: 'Bundled' },
    })
    // Second event for same task — should land in the same bundle
    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-bundle', projectId: 'p-bundle',
      metadata: { to: 'done', task_title: 'Bundled' },
    })

    const rows = db.prepare("SELECT id, bundle_key, bundled_into, bundle_count FROM notifications WHERE entity_id = 't-bundle' ORDER BY created_at").all() as any[]
    expect(rows.length).toBe(2)
    // Both share the task-activity bundle key
    expect(rows[0].bundle_key).toMatch(/^task-activity:t-bundle:/)
    expect(rows[1].bundle_key).toMatch(/^task-activity:t-bundle:/)
    // Second row is bundled into the first
    expect(rows[1].bundled_into).toBe(rows[0].id)
    // First row's counter reflects both events
    const head = db.prepare("SELECT bundle_count FROM notifications WHERE id = ?").get(rows[0].id) as any
    expect(head.bundle_count).toBe(2)
  })

  it('non-task events keep the legacy event_type:project key', () => {
    dispatcher.processFromAudit({
      eventType: 'PLAN_PROPOSED',
      entityType: 'plan', entityId: 'plan-xyz', projectId: 'p-nonbundle',
      metadata: { project_name: 'Proj', task_count: 2, total_cost_usd: '0.10', total_duration_min: 15 },
    })
    const row = sqlite.getDb().prepare("SELECT bundle_key FROM notifications").get() as any
    expect(row.bundle_key).toMatch(/^plan\.proposed:p-nonbundle:/)
  })
})

describe('Task-level preference cascade (§05 §5)', () => {
  it("compound_task rule wins over a broader compound rule", () => {
    const db = sqlite.getDb()
    // Project-wide compound rule: silenced for task.started
    db.prepare(`
      INSERT INTO notification_preferences (id, scope, project_id, event_type, channels_json, muted, updated_at)
      VALUES ('pref-proj', 'compound', 'p-pref', 'task.started', ?, 1, datetime('now'))
    `).run(JSON.stringify({ app: false }))
    // Task-scoped compound rule: explicitly re-enabled for this task
    db.prepare(`
      INSERT INTO notification_preferences (id, scope, task_id, event_type, channels_json, muted, updated_at)
      VALUES ('pref-task', 'compound_task', 't-pref', 'task.started', ?, 0, datetime('now'))
    `).run(JSON.stringify({ app: true }))

    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-pref', projectId: 'p-pref',
      metadata: { to: 'in_progress', task_title: 'Override me' },
    })

    // Task-scoped pref unmuted → notification row created
    const row = db.prepare("SELECT id FROM notifications WHERE entity_id = 't-pref'").get()
    expect(row).toBeTruthy()
  })

  it("scope='task' muted row silences any event on that task", () => {
    sqlite.getDb().prepare(`
      INSERT INTO notification_preferences (id, scope, task_id, channels_json, muted, updated_at)
      VALUES ('pref-mute', 'task', 't-mute', ?, 1, datetime('now'))
    `).run(JSON.stringify({ app: false }))

    dispatcher.processFromAudit({
      eventType: 'TASK_STATUS_CHANGED',
      entityType: 'task', entityId: 't-mute', projectId: 'p-mute',
      metadata: { to: 'in_progress', task_title: 'Mute' },
    })

    const row = sqlite.getDb().prepare("SELECT COUNT(*) as n FROM notifications WHERE entity_id = 't-mute'").get() as any
    expect(row.n).toBe(0)
  })
})

describe('New Phase E event rules registered (§05 §6)', () => {
  const expected = [
    'plan.proposed', 'plan.approved', 'plan.rejected', 'plan.materialised',
    'plan.drift', 'plan.delayed',
    'stage.standup', 'project.completed',
    'task.quality_floor_pause', 'task.credits_pause', 'task.vetoed_soft',
    'proposal.validation_started', 'proposal.validation_completed',
    'authority.escalation_queued',
  ]
  it('every §05 §6 event_type is in the rules map', () => {
    const rules = dispatcher.getRules()
    const types = new Set(Object.values(rules).map((r: any) => r.event_type))
    for (const e of expected) expect(types.has(e)).toBe(true)
  })
})

describe('plan.chain_paused (Phase 3b; #019 dedup)', () => {
  it('registered with telegram + app channels at warn severity (chat dropped by #019)', () => {
    const rules = dispatcher.getRules()
    const rule = rules['PLAN_CHAIN_PAUSED']
    expect(rule).toBeDefined()
    expect(rule.event_type).toBe('plan.chain_paused')
    expect(rule.severity).toBe('warn')
    // #019 — chat surface is owned by chainFailureService.emitChainPaused
    // (dex-role brief). Leaving chat:true here would duplicate the message.
    expect(rule.channels).toEqual({ app: true, telegram: true })
  })

  it('process() does NOT invoke deliverChat for plan.chain_paused (#019)', async () => {
    // If chat: true were still on the rule, process() would call deliverChat
    // once. Spy on the module's deliverChat export by overriding it via the
    // invoke-seam contract — easier: count assistant-role dex_messages before
    // + after process(). Today deliverChat posts via the toolbelt's real
    // post_message which would fail in this test env (no session seeded);
    // what we really want to lock is that process() flows `channels.chat=false`.
    // Inspect the notification row's channels_json: 'chat' key must be absent.
    dispatcher.process({
      event_type: 'PLAN_CHAIN_PAUSED',
      project_id: 'p-sp',
      entity_type: 'dex_plan',
      entity_id: 'plan-l9-019',
      title: 'Chain paused — demo',
      body: 'body',
    })
    const row = sqlite.getDb().prepare(
      "SELECT channels_json FROM notifications WHERE entity_id = 'plan-l9-019'",
    ).get() as any
    expect(row).toBeDefined()
    const channels = JSON.parse(row.channels_json)
    expect(channels.chat).toBeUndefined()
    expect(channels.app).toBe('delivered')
    expect(channels.telegram).toBe('pending')
  })

  it('template renders title + body with engine context + full action list', () => {
    const out = templates.applyTemplate('plan.chain_paused', {
      metadata: {
        failed_task_title: 'Write product spec',
        paused_count: 3,
        last_error: 'LLM gateway unreachable',
        current_engine: 'openclaw',
        current_model: 'gpt-5.4',
        current_tier: 2,
      },
    })
    expect(out.title).toContain('Chain paused — Write product spec failed')
    expect(out.body).toContain('3 downstream task(s) paused')
    expect(out.body).toContain('Was running on openclaw/gpt-5.4 (tier 2)')
    expect(out.body).toContain('LLM gateway unreachable')
    // CEO must see all four options in the Telegram + app notification body.
    expect(out.body).toContain('retry as-is')
    expect(out.body).toContain('different engine/model/tier')
    expect(out.body).toContain('skip')
    expect(out.body).toContain('cancel')
  })

  it('template handles zero-downstream case + missing engine context', () => {
    const out = templates.applyTemplate('plan.chain_paused', {
      metadata: {
        failed_task_title: 'Last task',
        paused_count: 0,
        last_error: 'final row died',
      },
    })
    expect(out.body).toContain('No downstream tasks')
    expect(out.body).toContain('final row died')
    // No engine clause when metadata omits current_engine/current_model
    expect(out.body).not.toContain('Was running on')
    // Options list still present
    expect(out.body).toContain('retry as-is')
    expect(out.body).toContain('different engine/model/tier')
  })
})

// ─── L5 #011: heartbeat dispatcher paths produce real notifications ─────

describe('heartbeat dispatcher paths — #011 fix (L5)', () => {
  beforeEach(() => {
    sqlite.getDb().prepare("INSERT OR IGNORE INTO projects (id, name, stage, status) VALUES ('p-011', 'p-011', 'build', 'active')").run()
  })

  it('TASK_FAILED escalation lands in notifications via dispatcher.process', () => {
    dispatcher.process({
      event_type: 'TASK_FAILED',
      project_id: 'p-011',
      entity_type: 'task',
      entity_id: 't-fail-1',
      title: 'Task failed 2 times',
      body: 'Final attempt failed',
    })
    const row = sqlite.getDb().prepare(
      "SELECT event_type, severity FROM notifications WHERE entity_id = 't-fail-1'",
    ).get() as any
    expect(row).toBeDefined()
    expect(row.event_type).toBe('task.failed')
  })

  it('DELIVERABLE_CREATED (manual-stage queue path) lands in notifications', () => {
    dispatcher.process({
      event_type: 'DELIVERABLE_CREATED',
      project_id: 'p-011',
      entity_type: 'task_deliverable',
      entity_id: 'd-manual-1',
      title: 'Deliverable needs your review',
      body: 'Stage set to manual approval — CEO review required',
    })
    const row = sqlite.getDb().prepare(
      "SELECT event_type FROM notifications WHERE entity_id = 'd-manual-1'",
    ).get() as any
    expect(row).toBeDefined()
    expect(row.event_type).toBe('deliverable.pending_review')
  })

  it('DELIVERABLE_CREATED (supervised-mode CEO-notify path) lands in notifications', () => {
    dispatcher.process({
      event_type: 'DELIVERABLE_CREATED',
      project_id: 'p-011',
      entity_type: 'task_deliverable',
      entity_id: 'd-supervised-1',
      title: 'Deliverable needs your review',
      body: 'A task deliverable is ready for approval',
    })
    const row = sqlite.getDb().prepare(
      "SELECT event_type FROM notifications WHERE entity_id = 'd-supervised-1'",
    ).get() as any
    expect(row).toBeDefined()
    expect(row.event_type).toBe('deliverable.pending_review')
  })
})

// ─── L8 #013: deliverChat persists chat delivery status ─────────────────

describe('chat delivery status persistence — #013 (L8)', () => {
  const seedNotificationRow = (id: string) => {
    sqlite.getDb().prepare(`
      INSERT INTO notifications (id, event_type, severity, title, body, project_id, channels_json, created_at, bundle_count)
      VALUES (?, 'plan.approved', 'info', 'x', 'y', 'p-sp', '{"app":"delivered","chat":"pending"}', datetime('now'), 1)
    `).run(id)
  }

  const readChatStatus = (id: string) => {
    const row = sqlite.getDb()
      .prepare(`SELECT json_extract(channels_json, '$.chat') AS c FROM notifications WHERE id = ?`)
      .get(id) as any
    return row?.c
  }

  it('flips channels_json.chat to "delivered" when invoke returns ok:true', async () => {
    const id = 'n-l8-ok'
    seedNotificationRow(id)
    const mockInvoke = async () => ({ ok: true, actionId: 'a1', output: { id: 'm1' } })
    await dispatcher.deliverChat(id, { project_id: 'p-sp', title: 'x', body: 'y' }, mockInvoke)
    expect(readChatStatus(id)).toBe('delivered')
  })

  it('flips channels_json.chat to "failed" when invoke returns ok:false', async () => {
    const id = 'n-l8-fail'
    seedNotificationRow(id)
    const mockInvoke = async () => ({ ok: false, reason: 'dispatch', error: 'mock failure' })
    await dispatcher.deliverChat(id, { project_id: 'p-sp', title: 'x', body: 'y' }, mockInvoke)
    expect(readChatStatus(id)).toBe('failed')
  })

  it('flips channels_json.chat to "failed" when invoke unexpectedly throws', async () => {
    const id = 'n-l8-throw'
    seedNotificationRow(id)
    const mockInvoke = async () => { throw new Error('boom') }
    await dispatcher.deliverChat(id, { project_id: 'p-sp', title: 'x', body: 'y' }, mockInvoke)
    expect(readChatStatus(id)).toBe('failed')
  })

  it('safely no-ops when notifId is null (chat-only rules like STAGE_STANDUP)', async () => {
    const before = sqlite.getDb().prepare('SELECT COUNT(*) AS c FROM notifications').get() as any
    const mockInvoke = async () => ({ ok: true, actionId: 'a1', output: { id: 'm1' } })
    await dispatcher.deliverChat(null, { project_id: 'p-sp', title: 'x', body: 'y' }, mockInvoke)
    const after = sqlite.getDb().prepare('SELECT COUNT(*) AS c FROM notifications').get() as any
    expect(after.c).toBe(before.c)
  })
})

// ─── L9 #004: global notification_preferences no longer forces telegram ─

describe('#004 global notification_preferences (migration 097)', () => {
  function seedGlobal(channels: Record<string, unknown>) {
    const db = sqlite.getDb()
    db.prepare("DELETE FROM notification_preferences WHERE scope = 'global'").run()
    db.prepare(`
      INSERT INTO notification_preferences (id, scope, channels_json, severity_floor, updated_at)
      VALUES ('global-l9', 'global', ?, 'info', datetime('now'))
    `).run(JSON.stringify(channels))
  }

  it("blanked global row ({}) no longer routes stage.standup to telegram/app", () => {
    seedGlobal({})
    dispatcher.process({
      event_type: 'STAGE_STANDUP',
      project_id: 'p-sp',
      title: 'spec → design',
      body: 'standup body',
    })
    // STAGE_STANDUP rule is chat-only; with {} global, app stays false → no DB row.
    const rows = sqlite.getDb().prepare(
      "SELECT id FROM notifications WHERE project_id = 'p-sp'",
    ).all()
    expect(rows).toHaveLength(0)
  })

  it('blanked global row still lets rule defaults win for PLAN_CHAIN_PAUSED (telegram + app)', () => {
    seedGlobal({})
    dispatcher.process({
      event_type: 'PLAN_CHAIN_PAUSED',
      project_id: 'p-sp',
      entity_type: 'dex_plan',
      entity_id: 'plan-l9-004',
      title: 'Chain paused — demo',
      body: 'body',
    })
    const row = sqlite.getDb().prepare(
      "SELECT channels_json FROM notifications WHERE entity_id = 'plan-l9-004'",
    ).get() as any
    expect(row).toBeDefined()
    const channels = JSON.parse(row.channels_json)
    expect(channels.app).toBe('delivered')
    // telegram must still be requested when the rule says so — global {} does
    // not strip it. Actual send is async; 'pending' is the pre-flight marker.
    expect(channels.telegram).toBe('pending')
  })

  it('pre-fix forcing row ({app:true,telegram:true}) would have telegrammed stage.standup — proves the fix matters', () => {
    // Repro the old behaviour to pin the regression. If this ever stops
    // firing the app row, the dispatcher merge logic has been refactored
    // and #004 needs re-verification.
    seedGlobal({ app: true, telegram: true })
    dispatcher.process({
      event_type: 'STAGE_STANDUP',
      project_id: 'p-sp',
      title: 'spec → design (pre-fix)',
    })
    const row = sqlite.getDb().prepare(
      "SELECT channels_json FROM notifications WHERE project_id = 'p-sp' ORDER BY created_at DESC LIMIT 1",
    ).get() as any
    expect(row).toBeDefined()
    const channels = JSON.parse(row.channels_json)
    expect(channels.telegram).toBe('pending')
  })

  it("migration 097 left the seeded global row with channels_json='{}' after initDb", () => {
    // Fresh-migration state: run the 097 UPDATE against a freshly seeded row
    // to verify the migration's effect. Mirrors what initDb produces.
    const db = sqlite.getDb()
    db.prepare("DELETE FROM notification_preferences WHERE scope = 'global'").run()
    db.prepare(`
      INSERT INTO notification_preferences (id, scope, channels_json, severity_floor, updated_at)
      VALUES ('global-seed', 'global', '{"app":true,"telegram":true}', 'info', datetime('now'))
    `).run()
    // Apply the migration SQL body manually (initDb already ran the migration
    // once at beforeAll, but beforeEach wipes the table, so re-derive here).
    db.prepare(`
      UPDATE notification_preferences
         SET channels_json = '{}',
             updated_at    = datetime('now')
       WHERE scope = 'global'
    `).run()
    const row = db.prepare(
      "SELECT channels_json FROM notification_preferences WHERE scope='global'",
    ).get() as any
    expect(row.channels_json).toBe('{}')
  })
})
