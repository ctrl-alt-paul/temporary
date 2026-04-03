/** @module server/services/briefService — brief versioning for projects */

import * as briefRepo from '../repos/briefRepo.js'
import { randomUUID } from 'node:crypto'
import { getProject } from './projectService.js'
import { NotFoundError } from '../utils/errors.js'

/** Get all brief versions for a project, latest first */
export function getBriefVersions(projectId) {
  return briefRepo.findByProjectId(projectId)
}

/**
 * Create a new brief version for a project.
 * Builds a complete brief document with changes_from_previous summary.
 */
export function createBriefVersion(projectId, { contentJson, changesFromPrevious = null }) {
  const project = getProject(projectId)
  if (!project) throw new NotFoundError('Project', projectId)

  const id = randomUUID()

  // Get max version for this project's briefs
  const maxRow = briefRepo.maxVersionByProjectId(projectId)
  const newVersion = (maxRow?.max_version ?? 0) + 1

  // Merge changes_from_previous into content JSON
  let content = typeof contentJson === 'string' ? JSON.parse(contentJson) : contentJson
  if (changesFromPrevious) {
    content.changes_from_previous = changesFromPrevious
  }

  briefRepo.create({
    id, idea_id: null, project_id: projectId, version: newVersion,
    status: 'approved', content_json: JSON.stringify(content),
    created_at: new Date().toISOString(), approved_at: new Date().toISOString(), approved_by: 'CEO',
  })

  return briefRepo.findById(id)
}

/**
 * Build a new brief from applied brief_changes canvas items.
 * Merges changes into the previous brief (if any) to produce a complete document.
 * For v1.0 (no prior brief), changes_from_previous is omitted — it's the initial brief.
 */
export function buildBriefFromChanges(projectId, changeContents) {
  // Get latest brief as base
  const latestBrief = briefRepo.findLatestByProjectId(projectId)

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
