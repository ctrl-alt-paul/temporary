/** @module server/services/briefService — brief versioning for projects */

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'
import { getProject } from './projectService.js'

/** Get all brief versions for a project, latest first */
export function getBriefVersions(projectId) {
  const db = getDb()
  return db.prepare(`
    SELECT id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by
    FROM briefs WHERE project_id = ?
    ORDER BY version DESC
  `).all(projectId)
}

/**
 * Create a new brief version for a project.
 * Builds a complete brief document with changes_from_previous summary.
 */
export function createBriefVersion(projectId, { contentJson, changesFromPrevious = null }) {
  const project = getProject(projectId)
  if (!project) throw new Error('Project not found')

  const db = getDb()
  const id = randomUUID()

  // Get max version for this project's briefs
  const maxRow = db.prepare(
    'SELECT COALESCE(MAX(version), 0) as max_version FROM briefs WHERE project_id = ?'
  ).get(projectId)
  const newVersion = (maxRow?.max_version ?? 0) + 1

  // Merge changes_from_previous into content JSON
  let content = typeof contentJson === 'string' ? JSON.parse(contentJson) : contentJson
  if (changesFromPrevious) {
    content.changes_from_previous = changesFromPrevious
  }

  db.prepare(`
    INSERT INTO briefs (id, idea_id, project_id, version, status, content_json, created_at, approved_at, approved_by)
    VALUES (?, NULL, ?, ?, 'approved', ?, datetime('now'), datetime('now'), 'CEO')
  `).run(id, projectId, newVersion, JSON.stringify(content))

  return db.prepare('SELECT * FROM briefs WHERE id = ?').get(id)
}

/**
 * Build a new brief from applied brief_changes canvas items.
 * Merges changes into the previous brief (if any) to produce a complete document.
 * For v1.0 (no prior brief), changes_from_previous is omitted — it's the initial brief.
 */
export function buildBriefFromChanges(projectId, changeContents) {
  const db = getDb()
  // Get latest brief as base
  const latestBrief = db.prepare(
    'SELECT content_json, version FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1'
  ).get(projectId)

  let base = {}
  if (latestBrief) {
    try { base = JSON.parse(latestBrief.content_json) } catch { /* start fresh */ }
  }

  const newVersion = (latestBrief?.version ?? 0) + 1
  const updated = { ...base }

  // Only add changes_from_previous for v1.1+ (v1.0 is the initial brief, no "previous")
  if (latestBrief) {
    updated.changes_from_previous = `v${newVersion}: ${changeContents.join('. ')}`
  }

  return updated
}
