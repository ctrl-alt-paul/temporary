/**
 * @module impactRepo
 * Repository for impact_assessments, impact_assessment_items, and impact_assessment_questions tables.
 * All direct SQL access for impact assessments is consolidated here.
 */
import { getDb } from '../db/sqlite.js'

// ─── Assessments ───────────────────────────────────────────────────────────

export function findById(id, db = getDb()) {
  return db.prepare('SELECT * FROM impact_assessments WHERE id = ?').get(id)
}

export function findByProjectId(projectId, db = getDb()) {
  return db.prepare(
    `SELECT ia.*,
       (SELECT COUNT(*) FROM impact_assessment_items WHERE assessment_id = ia.id AND impact_level != 'none') as affected_count,
       (SELECT COUNT(*) FROM impact_assessment_questions WHERE assessment_id = ia.id AND status = 'pending') as pending_questions
     FROM impact_assessments ia WHERE ia.project_id = ? ORDER BY ia.created_at DESC`
  ).all(projectId)
}

export function findActive(projectId, db = getDb()) {
  return db.prepare(
    "SELECT id FROM impact_assessments WHERE project_id = ? AND status IN ('pending', 'analysing', 'ready') ORDER BY created_at DESC LIMIT 1"
  ).get(projectId)
}

export function createAssessment(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO impact_assessments (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateStatus(id, status, db = getDb()) {
  db.prepare('UPDATE impact_assessments SET status = ? WHERE id = ?').run(status, id)
}

export function updateStatusWithReview(id, status, db = getDb()) {
  db.prepare("UPDATE impact_assessments SET status = ?, reviewed_at = datetime('now') WHERE id = ?").run(status, id)
}

export function updateSummary(id, summary, db = getDb()) {
  db.prepare('UPDATE impact_assessments SET summary = ? WHERE id = ?').run(summary, id)
}

// ─── Items ─────────────────────────────────────────────────────────────────

export function findItemsByAssessment(assessmentId, db = getDb()) {
  return db.prepare(
    `SELECT iai.*, t.title as task_title, t.status as task_status, t.stage as task_stage,
            d.name as department_name
     FROM impact_assessment_items iai
     JOIN tasks t ON t.id = iai.task_id
     LEFT JOIN departments d ON d.id = t.department_id
     WHERE iai.assessment_id = ?
     ORDER BY CASE iai.impact_level WHEN 'critical' THEN 1 WHEN 'major' THEN 2
              WHEN 'moderate' THEN 3 WHEN 'minor' THEN 4 ELSE 5 END`
  ).all(assessmentId)
}

export function createItem(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO impact_assessment_items (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function updateItem(id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE impact_assessment_items SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

export function recordDecision(id, decision, notes, db = getDb()) {
  db.prepare(
    "UPDATE impact_assessment_items SET ceo_decision = ?, ceo_notes = ?, decided_at = datetime('now') WHERE id = ?"
  ).run(decision, notes, id)
}

export function countUndecided(assessmentId, db = getDb()) {
  return db.prepare(
    "SELECT COUNT(*) as count FROM impact_assessment_items WHERE assessment_id = ? AND ceo_decision IS NULL AND impact_level != 'none'"
  ).get(assessmentId)
}

// ─── Questions ─────────────────────────────────────────────────────────────

export function findQuestionsByAssessment(assessmentId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM impact_assessment_questions WHERE assessment_id = ? ORDER BY created_at'
  ).all(assessmentId)
}

export function addQuestion(fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO impact_assessment_questions (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

export function answerQuestion(id, answer, db = getDb()) {
  db.prepare(
    "UPDATE impact_assessment_questions SET answer = ?, status = 'answered', answered_at = datetime('now') WHERE id = ?"
  ).run(answer, id)
}

export function countPendingQuestions(assessmentId, db = getDb()) {
  return db.prepare(
    "SELECT COUNT(*) as count FROM impact_assessment_questions WHERE assessment_id = ? AND status = 'pending'"
  ).get(assessmentId)
}
