/**
 * Impact assessment service — brief diff, per-task impact analysis, CEO review.
 * Triggered when a new brief version is generated for a project with existing tasks.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'

// ─── Brief Diff ─────────────────────────────────────────────────────────

/**
 * Compare two brief content objects and return a structured diff.
 * Returns { changes: [...], addedFields, removedFields, modifiedFields }
 */
export function diffBriefs(fromContent, toContent) {
  const changes = []

  const allKeys = new Set([...Object.keys(fromContent), ...Object.keys(toContent)])
  // Skip metadata fields
  const skipKeys = new Set(['generatedAt', 'completionPct'])

  for (const key of allKeys) {
    if (skipKeys.has(key)) continue
    const fromVal = fromContent[key]
    const toVal = toContent[key]

    if (fromVal === undefined && toVal !== undefined) {
      changes.push({ field: key, type: 'added', to: toVal })
    } else if (fromVal !== undefined && toVal === undefined) {
      changes.push({ field: key, type: 'removed', from: fromVal })
    } else if (key === 'features') {
      // Deep diff features by MoSCoW category
      const featureChanges = diffFeatures(fromVal, toVal)
      if (featureChanges.length > 0) {
        changes.push({ field: 'features', type: 'modified', details: featureChanges })
      }
    } else if (key === 'risks') {
      const risksChanged = JSON.stringify(fromVal) !== JSON.stringify(toVal)
      if (risksChanged) {
        changes.push({ field: 'risks', type: 'modified', from: fromVal, to: toVal })
      }
    } else if (key === 'decisions') {
      const decisionsChanged = JSON.stringify(fromVal) !== JSON.stringify(toVal)
      if (decisionsChanged) {
        changes.push({ field: 'decisions', type: 'modified', from: fromVal, to: toVal })
      }
    } else if (typeof fromVal === 'string' && typeof toVal === 'string') {
      if (fromVal.trim() !== toVal.trim()) {
        changes.push({ field: key, type: 'modified', from: fromVal, to: toVal })
      }
    } else if (JSON.stringify(fromVal) !== JSON.stringify(toVal)) {
      changes.push({ field: key, type: 'modified', from: fromVal, to: toVal })
    }
  }

  return {
    changes,
    addedFields: changes.filter(c => c.type === 'added').map(c => c.field),
    removedFields: changes.filter(c => c.type === 'removed').map(c => c.field),
    modifiedFields: changes.filter(c => c.type === 'modified').map(c => c.field),
    hasChanges: changes.length > 0,
  }
}

function diffFeatures(from, to) {
  const changes = []
  const categories = ['must', 'should', 'could', 'wontHave']

  for (const cat of categories) {
    const fromItems = (from?.[cat] ?? []).map(s => s.trim().toLowerCase())
    const toItems = (to?.[cat] ?? []).map(s => s.trim().toLowerCase())

    const added = (to?.[cat] ?? []).filter(s => !fromItems.includes(s.trim().toLowerCase()))
    const removed = (from?.[cat] ?? []).filter(s => !toItems.includes(s.trim().toLowerCase()))

    if (added.length > 0) changes.push({ category: cat, type: 'added', items: added })
    if (removed.length > 0) changes.push({ category: cat, type: 'removed', items: removed })
  }

  return changes
}

// ─── Assessment CRUD ────────────────────────────────────────────────────

export function createAssessment(projectId, fromBriefId, toBriefId) {
  const db = getDb()

  // Get brief contents for diff
  const fromBrief = db.prepare('SELECT content_json FROM briefs WHERE id = ?').get(fromBriefId)
  const toBrief = db.prepare('SELECT content_json FROM briefs WHERE id = ?').get(toBriefId)
  if (!fromBrief || !toBrief) throw new Error('Brief not found')

  const fromContent = JSON.parse(fromBrief.content_json)
  const toContent = JSON.parse(toBrief.content_json)
  const diff = diffBriefs(fromContent, toContent)

  if (!diff.hasChanges) {
    return { id: null, noChanges: true }
  }

  const id = randomUUID()
  const summary = buildDiffSummary(diff)

  db.prepare(`
    INSERT INTO impact_assessments (id, project_id, from_brief_id, to_brief_id, status, diff_json, summary, created_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?, datetime('now'))
  `).run(id, projectId, fromBriefId, toBriefId, JSON.stringify(diff), summary)

  // Create impact items for all existing tasks
  const tasks = db.prepare('SELECT id, title, status, stage FROM tasks WHERE project_id = ?').all(projectId)
  for (const task of tasks) {
    db.prepare(`
      INSERT INTO impact_assessment_items (id, assessment_id, task_id, impact_level, recommendation)
      VALUES (?, ?, ?, 'none', 'keep')
    `).run(randomUUID(), id, task.id)
  }

  logAudit(db, 'IMPACT_ASSESSMENT_CREATED', 'impact_assessment', id, projectId,
    `Impact assessment created: brief v${fromContent.name || ''} → v${toContent.name || ''}`,
    { fromBriefId, toBriefId, changeCount: diff.changes.length, taskCount: tasks.length }
  )

  return getAssessment(id)
}

export function getAssessment(id) {
  const db = getDb()
  const assessment = db.prepare('SELECT * FROM impact_assessments WHERE id = ?').get(id)
  if (!assessment) return null

  const items = db.prepare(`
    SELECT iai.*, t.title as task_title, t.status as task_status, t.stage as task_stage,
           d.name as department_name
    FROM impact_assessment_items iai
    JOIN tasks t ON t.id = iai.task_id
    LEFT JOIN departments d ON d.id = t.department_id
    WHERE iai.assessment_id = ?
    ORDER BY
      CASE iai.impact_level WHEN 'invalidated' THEN 0 WHEN 'major' THEN 1 WHEN 'minor' THEN 2 WHEN 'none' THEN 3 END
  `).all(id)

  const questions = db.prepare(
    'SELECT * FROM impact_assessment_questions WHERE assessment_id = ? ORDER BY created_at'
  ).all(id)

  return {
    ...assessment,
    diff: assessment.diff_json ? JSON.parse(assessment.diff_json) : null,
    items,
    questions,
    pendingQuestions: questions.filter(q => q.status === 'pending').length,
  }
}

export function getProjectAssessments(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT ia.*, 
      (SELECT COUNT(*) FROM impact_assessment_items WHERE assessment_id = ia.id AND impact_level != 'none') as affected_count,
      (SELECT COUNT(*) FROM impact_assessment_questions WHERE assessment_id = ia.id AND status = 'pending') as pending_questions
    FROM impact_assessments ia
    WHERE ia.project_id = ?
    ORDER BY ia.created_at DESC
  `).all(projectId)
}

export function getActiveAssessment(projectId) {
  const db = getDb()
  const row = db.prepare(`
    SELECT id FROM impact_assessments
    WHERE project_id = ? AND status IN ('pending', 'analysing', 'ready')
    ORDER BY created_at DESC LIMIT 1
  `).get(projectId)
  if (!row) return null
  return getAssessment(row.id)
}

// ─── Assessment Updates (from LLM analysis) ─────────────────────────────

export function updateAssessmentItem(itemId, updates) {
  const db = getDb()
  const allowed = ['impact_level', 'reasoning', 'recommendation']
  const sets = []
  const params = []

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      sets.push(`${key} = ?`)
      params.push(value)
    }
  }

  if (sets.length === 0) return
  params.push(itemId)
  db.prepare(`UPDATE impact_assessment_items SET ${sets.join(', ')} WHERE id = ?`).run(...params)
}

export function updateAssessmentStatus(id, status) {
  const db = getDb()
  const validStatuses = ['pending', 'analysing', 'ready', 'reviewed', 'dismissed']
  if (!validStatuses.includes(status)) throw new Error(`Invalid status: ${status}`)

  // If moving to 'ready' but no items are actually affected, auto-dismiss
  if (status === 'ready') {
    const affected = db.prepare(
      "SELECT COUNT(*) as count FROM impact_assessment_items WHERE assessment_id = ? AND impact_level != 'none'"
    ).get(id)
    if (affected && affected.count === 0) {
      status = 'dismissed'
    }
  }

  const updates = status === 'reviewed' || status === 'dismissed'
    ? "status = ?, reviewed_at = datetime('now')"
    : 'status = ?'

  db.prepare(`UPDATE impact_assessments SET ${updates} WHERE id = ?`).run(status, id)
}

export function updateAssessmentSummary(id, summary) {
  const db = getDb()
  db.prepare('UPDATE impact_assessments SET summary = ? WHERE id = ?').run(summary, id)
}

// ─── CEO Decisions ──────────────────────────────────────────────────────

export function decideOnItem(itemId, decision, notes = '') {
  const db = getDb()
  const validDecisions = ['approved', 'dismissed', 'modified']
  if (!validDecisions.includes(decision)) throw new Error(`Invalid decision: ${decision}`)

  db.prepare(`
    UPDATE impact_assessment_items SET ceo_decision = ?, ceo_notes = ?, decided_at = datetime('now')
    WHERE id = ?
  `).run(decision, notes || null, itemId)

  // Check if all items are decided
  const item = db.prepare('SELECT assessment_id FROM impact_assessment_items WHERE id = ?').get(itemId)
  if (item) {
    const undecided = db.prepare(
      "SELECT COUNT(*) as count FROM impact_assessment_items WHERE assessment_id = ? AND ceo_decision IS NULL AND impact_level != 'none'"
    ).get(item.assessment_id)
    if (undecided.count === 0) {
      updateAssessmentStatus(item.assessment_id, 'reviewed')
    }
  }
}

// ─── Questions ──────────────────────────────────────────────────────────

export function addQuestion(assessmentId, question) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO impact_assessment_questions (id, assessment_id, question, status, created_at)
    VALUES (?, ?, ?, 'pending', datetime('now'))
  `).run(id, assessmentId, question)
  return { id, question, status: 'pending' }
}

export function answerQuestion(questionId, answer) {
  const db = getDb()
  db.prepare(`
    UPDATE impact_assessment_questions SET answer = ?, status = 'answered', answered_at = datetime('now')
    WHERE id = ?
  `).run(answer, questionId)

  // Check if all questions answered — if so, assessment can proceed
  const q = db.prepare('SELECT assessment_id FROM impact_assessment_questions WHERE id = ?').get(questionId)
  if (q) {
    const pending = db.prepare(
      "SELECT COUNT(*) as count FROM impact_assessment_questions WHERE assessment_id = ? AND status = 'pending'"
    ).get(q.assessment_id)
    return { allAnswered: pending.count === 0, assessmentId: q.assessment_id }
  }
  return { allAnswered: false }
}

// ─── Brief Staleness Check ──────────────────────────────────────────────

export function checkBriefStaleness(projectId) {
  const db = getDb()

  // Get the idea linked to this project
  const idea = db.prepare('SELECT id FROM ideas WHERE project_id = ?').get(projectId)
  if (!idea) return { stale: false, reason: 'no_idea' }

  // Get the LATEST brief for this idea (not just project-linked ones)
  const brief = db.prepare(`
    SELECT b.id, b.content_json, b.created_at as brief_created
    FROM briefs b WHERE b.idea_id = ? ORDER BY b.version DESC LIMIT 1
  `).get(idea.id)
  if (!brief) return { stale: false, reason: 'no_brief' }

  // Check for canvas items created OR updated after brief generation
  const newerItems = db.prepare(`
    SELECT COUNT(*) as count FROM canvas_items
    WHERE idea_id = ? AND (created_at > ? OR updated_at > ?)
  `).get(idea.id, brief.brief_created, brief.brief_created)

  if (newerItems.count > 0) {
    return {
      stale: true,
      briefId: brief.id,
      ideaId: idea.id,
      newerItemsCount: newerItems.count,
      briefCreatedAt: brief.brief_created,
    }
  }

  return { stale: false }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function buildDiffSummary(diff) {
  const parts = []
  if (diff.addedFields.length > 0) parts.push(`Added: ${diff.addedFields.join(', ')}`)
  if (diff.removedFields.length > 0) parts.push(`Removed: ${diff.removedFields.join(', ')}`)
  if (diff.modifiedFields.length > 0) parts.push(`Changed: ${diff.modifiedFields.join(', ')}`)

  // Feature-specific detail
  for (const change of diff.changes) {
    if (change.field === 'features' && change.details) {
      for (const fd of change.details) {
        if (fd.type === 'added') parts.push(`New ${fd.category} features: ${fd.items.length}`)
        if (fd.type === 'removed') parts.push(`Removed ${fd.category} features: ${fd.items.length}`)
      }
    }
  }

  return parts.join('. ') || 'No significant changes'
}

function logAudit(db, eventType, entityType, entityId, projectId, message, metadata = null) {
  db.prepare(`
    INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(randomUUID(), eventType, entityType, entityId, projectId, message, metadata ? JSON.stringify(metadata) : null)
}
