/**
 * Impact assessment service — brief diff, per-task impact analysis, CEO review.
 * Triggered when a new brief version is generated for a project with existing tasks.
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { logAudit } from '../utils/audit.js'
import * as impactRepo from '../repos/impactRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import * as taskRepo from '../repos/taskRepo.js'
import * as ideaRepo from '../repos/ideaRepo.js'
import * as canvasRepo from '../repos/canvasRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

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
  // Get brief contents for diff
  const fromBrief = briefRepo.findContentById(fromBriefId)
  const toBrief = briefRepo.findContentById(toBriefId)
  if (!fromBrief || !toBrief) throw new NotFoundError('Brief', !fromBrief ? fromBriefId : toBriefId)

  const fromContent = JSON.parse(fromBrief.content_json)
  const toContent = JSON.parse(toBrief.content_json)
  const diff = diffBriefs(fromContent, toContent)

  if (!diff.hasChanges) {
    return { id: null, noChanges: true }
  }

  const id = randomUUID()
  const summary = buildDiffSummary(diff)

  impactRepo.createAssessment({
    id,
    project_id: projectId,
    from_brief_id: fromBriefId,
    to_brief_id: toBriefId,
    status: 'pending',
    diff_json: JSON.stringify(diff),
    summary,
    created_at: new Date().toISOString(),
  })

  // Create impact items for all existing tasks
  const tasks = taskRepo.listForAssessment(projectId)
  for (const task of tasks) {
    impactRepo.createItem({
      id: randomUUID(),
      assessment_id: id,
      task_id: task.id,
      impact_level: 'none',
      recommendation: 'keep',
    })
  }

  logAudit(getDb(), 'IMPACT_ASSESSMENT_CREATED', 'impact_assessment', id, projectId,
    `Impact assessment created: brief v${fromContent.name || ''} → v${toContent.name || ''}`,
    { fromBriefId, toBriefId, changeCount: diff.changes.length, taskCount: tasks.length }
  )

  return getAssessment(id)
}

export function getAssessment(id) {
  const assessment = impactRepo.findById(id)
  if (!assessment) return null

  const items = impactRepo.findItemsByAssessment(id)
  const questions = impactRepo.findQuestionsByAssessment(id)

  return {
    ...assessment,
    diff: assessment.diff_json ? JSON.parse(assessment.diff_json) : null,
    items,
    questions,
    pendingQuestions: questions.filter(q => q.status === 'pending').length,
  }
}

export function getProjectAssessments(projectId) {
  return impactRepo.findByProjectId(projectId)
}

export function getActiveAssessment(projectId) {
  const row = impactRepo.findActive(projectId)
  if (!row) return null
  return getAssessment(row.id)
}

// ─── Assessment Updates (from LLM analysis) ─────────────────────────────

export function updateAssessmentItem(itemId, updates) {
  const allowed = ['impact_level', 'reasoning', 'recommendation']
  const filtered = {}

  for (const [key, value] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      filtered[key] = value
    }
  }

  if (Object.keys(filtered).length === 0) return
  impactRepo.updateItem(itemId, filtered)
}

export function updateAssessmentStatus(id, status) {
  const validStatuses = ['pending', 'analysing', 'ready', 'reviewed', 'dismissed']
  if (!validStatuses.includes(status)) throw new ValidationError(`Invalid status: ${status}`)

  // If moving to 'ready' but no items are actually affected, auto-dismiss
  if (status === 'ready') {
    const items = impactRepo.findItemsByAssessment(id)
    const affectedCount = items.filter(i => i.impact_level !== 'none').length
    if (affectedCount === 0) {
      status = 'dismissed'
    }
  }

  if (status === 'reviewed' || status === 'dismissed') {
    impactRepo.updateStatusWithReview(id, status)
  } else {
    impactRepo.updateStatus(id, status)
  }
}

export function updateAssessmentSummary(id, summary) {
  impactRepo.updateSummary(id, summary)
}

// ─── CEO Decisions ──────────────────────────────────────────────────────

export function decideOnItem(itemId, decision, notes = '') {
  const validDecisions = ['approved', 'dismissed', 'modified']
  if (!validDecisions.includes(decision)) throw new ValidationError(`Invalid decision: ${decision}`)

  impactRepo.recordDecision(itemId, decision, notes || null)

  // Check if all items are decided — need assessment_id (no repo helper for single-item lookup)
  const db = getDb()
  const itemRow = db.prepare('SELECT assessment_id FROM impact_assessment_items WHERE id = ?').get(itemId)
  if (itemRow) {
    const undecided = impactRepo.countUndecided(itemRow.assessment_id)
    if (undecided.count === 0) {
      updateAssessmentStatus(itemRow.assessment_id, 'reviewed')
    }
  }
}

// ─── Questions ──────────────────────────────────────────────────────────

export function addQuestion(assessmentId, question) {
  const id = randomUUID()
  impactRepo.addQuestion({
    id,
    assessment_id: assessmentId,
    question,
    status: 'pending',
    created_at: new Date().toISOString(),
  })
  return { id, question, status: 'pending' }
}

export function answerQuestion(questionId, answer) {
  impactRepo.answerQuestion(questionId, answer)

  // Check if all questions answered — need assessment_id (no repo helper for single-question lookup)
  const db = getDb()
  const q = db.prepare('SELECT assessment_id FROM impact_assessment_questions WHERE id = ?').get(questionId)
  if (q) {
    const pending = impactRepo.countPendingQuestions(q.assessment_id)
    return { allAnswered: pending.count === 0, assessmentId: q.assessment_id }
  }
  return { allAnswered: false }
}

// ─── Brief Staleness Check ──────────────────────────────────────────────

export function checkBriefStaleness(projectId) {
  // Get the idea linked to this project
  const idea = ideaRepo.findByProjectId(projectId)
  if (!idea) return { stale: false, reason: 'no_idea' }

  // Get the LATEST brief for this idea (not just project-linked ones)
  const brief = briefRepo.findLatestByIdeaId(idea.id)
  if (!brief) return { stale: false, reason: 'no_brief' }

  // Check for canvas items created OR updated after brief generation
  const newerItems = canvasRepo.countNewerCanvasItems(idea.id, brief.created_at)

  if (newerItems.count > 0) {
    return {
      stale: true,
      briefId: brief.id,
      ideaId: idea.id,
      newerItemsCount: newerItems.count,
      briefCreatedAt: brief.created_at,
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
