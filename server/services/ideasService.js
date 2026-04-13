/**
 * Ideas Lab service — CRUD for ideas, messages, canvas items, and brief generation.
 */

import { getDb } from '../db/sqlite.js'
import { createProjectFromBrief } from './projectService.js'
import { createAssessment as createImpactAssessment } from './impactService.js'
import { randomUUID } from 'node:crypto'
import { VALID_CANVAS_SECTIONS } from '../constants/sections.js'
import { createCanvasCrud } from './canvasService.js'
import * as ideaRepo from '../repos/ideaRepo.js'
import * as canvasRepo from '../repos/canvasRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import * as taskRepo from '../repos/taskRepo.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

// ─── Ideas ─────────────────────────────────────────────────────────────────

export function listIdeas() {
  return ideaRepo.listAll()
}

export function getIdea(id) {
  return ideaRepo.findById(id) || null
}

export function createIdea(name) {
  const id = randomUUID()
  const now = new Date().toISOString()
  ideaRepo.create({ id, name, status: 'exploring', created_at: now, updated_at: now })
  return getIdea(id)
}

export function updateIdea(id, updates) {
  const allowed = ['name', 'status', 'summary', 'project_id', 'chat_engine', 'chat_model', 'cli_session_id']
  const filtered = {}
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      filtered[key] = updates[key]
    }
  }
  if (Object.keys(filtered).length === 0) return getIdea(id)
  ideaRepo.updateFields(id, filtered)
  return getIdea(id)
}

export function deleteIdea(id) {
  ideaRepo.deleteById(id)
}

/** Duplicate an idea: clones the idea row + all canvas items (no messages, no brief). */
export function duplicateIdea(sourceId) {
  const source = getIdea(sourceId)
  if (!source) throw new NotFoundError('Idea', sourceId)

  // Determine next number suffix for the name
  const baseName = source.name.replace(/\s+\d+$/, '') // strip trailing number if present
  const existing = ideaRepo.findExistingNames(baseName, `${baseName} %`)

  let maxNum = 1
  for (const row of existing) {
    if (row.name === baseName) continue
    const match = row.name.match(new RegExp(`^${baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+)$`))
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10))
  }
  const newName = `${baseName} ${maxNum + 1}`

  // Create the new idea
  const newId = randomUUID()
  const now = new Date().toISOString()
  ideaRepo.create({ id: newId, name: newName, status: 'exploring', created_at: now, updated_at: now })

  // Clone all canvas items
  const canvasItems = getCanvasItems(sourceId)
  const db = getDb()
  const cloneAll = db.transaction(() => {
    for (const item of canvasItems) {
      canvasRepo.createCanvasItem({
        id: randomUUID(), idea_id: newId, section: item.section, content: item.content,
        sort_order: item.sort_order, priority: item.priority, severity: item.severity,
        blocking: item.blocking, rationale: item.rationale, source_message_id: null,
        created_at: now, updated_at: now,
      })
    }
  })
  cloneAll()

  return getIdea(newId)
}

// ─── Messages ──────────────────────────────────────────────────────────────

export function getMessages(ideaId) {
  return ideaRepo.getMessages(ideaId)
}

export function addMessage(ideaId, role, content, metaJson = null) {
  const id = randomUUID()
  const now = new Date().toISOString()
  ideaRepo.addMessage({
    id, idea_id: ideaId, role, content, created_at: now,
    meta_json: metaJson ? JSON.stringify(metaJson) : null,
  })
  // Touch idea updated_at
  ideaRepo.touch(ideaId)
  return ideaRepo.findMessageById(id)
}

// ─── Canvas Items (via shared factory) ────────────────────────────────────

/** Touch ideas.updated_at for the given idea */
function touchIdeaUpdatedAt(ideaId) {
  if (!ideaId) return
  ideaRepo.touch(ideaId)
}

/** Sync idea name when canvas 'name' section has exactly 1 item */
function syncIdeaNameAfterAdd(ideaId, item) {
  if (item.section === 'name' && item.content?.trim()) {
    const nameCount = canvasRepo.countCanvasItemsBySection(ideaId, 'name')
    if (nameCount.c === 1) {
      ideaRepo.updateName(ideaId, item.content.trim())
    }
  }
  touchIdeaUpdatedAt(ideaId)
}

/** Sync idea name when updating a canvas item */
function syncIdeaNameAfterUpdate(id, updates) {
  if (!updates.content?.trim()) return
  const item = canvasRepo.getCanvasItemContext(id)
  if (item?.section === 'name') {
    const nameCount = canvasRepo.countCanvasItemsBySection(item.idea_id, 'name')
    if (nameCount.c === 1) {
      ideaRepo.updateName(item.idea_id, updates.content.trim())
    }
  }
  if (item) touchIdeaUpdatedAt(item.idea_id)
}

/** Touch updated_at after canvas item update (when name sync not needed) */
function touchIdeaAfterUpdate(id) {
  const item = canvasRepo.getCanvasItemParent(id)
  if (item) touchIdeaUpdatedAt(item.idea_id)
}

const ideasCanvas = createCanvasCrud({
  table: 'canvas_items',
  foreignKey: 'idea_id',
  validSections: VALID_CANVAS_SECTIONS,
  extraInsertCols: ['priority', 'severity', 'blocking', 'rationale'],
  extraUpdateCols: ['priority', 'severity', 'blocking', 'rationale'],
  booleanCols: ['blocking'],
  hooks: {
    afterAdd: (ideaId, item) => syncIdeaNameAfterAdd(ideaId, item),
    afterUpdate: (id, updates) => syncIdeaNameAfterUpdate(id, updates),
    afterDelete: (ideaId) => touchIdeaUpdatedAt(ideaId),
  },
})

export function getCanvasItems(ideaId) {
  return ideasCanvas.getItems(ideaId)
}

export function getCanvasState(ideaId) {
  const items = getCanvasItems(ideaId)
  const sections = {}
  for (const section of VALID_CANVAS_SECTIONS) {
    sections[section] = items.filter(i => i.section === section)
  }
  // 'questions' is excluded from completion — open questions don't indicate incompleteness
  const countableSections = VALID_CANVAS_SECTIONS.filter(s => s !== 'questions')
  const filledSections = countableSections.filter(s => sections[s].length > 0).length
  const completionPct = Math.round((filledSections / countableSections.length) * 100)
  return { sections, completionPct, filledSections, totalSections: countableSections.length }
}

export function addCanvasItem(ideaId, fields) {
  return ideasCanvas.addItem(ideaId, fields)
}

export function updateCanvasItem(id, updates) {
  return ideasCanvas.updateItem(id, updates)
}

export function deleteCanvasItem(id) {
  return ideasCanvas.deleteItem(id)
}

// ─── Canvas State for System Prompt ────────────────────────────────────────

/** Build a compact text representation of canvas state for system prompt injection */
export function buildCanvasStateForPrompt(ideaId) {
  const { sections, completionPct } = getCanvasState(ideaId)
  const lines = [`Canvas completion: ${completionPct}%\n`]
  
  for (const section of VALID_CANVAS_SECTIONS) {
    const items = sections[section]
    if (items.length === 0) {
      lines.push(`${section}: (empty)`)
    } else {
      lines.push(`${section}:`)
      for (const item of items) {
        const shortId = item.id.slice(0, 4)
        let line = `  - [${shortId}] ${item.content}`
        if (item.priority) line += ` [${item.priority}]`
        if (item.severity) line += ` [severity: ${item.severity}]`
        if (item.blocking) line += ` [BLOCKING]`
        lines.push(line)
      }
    }
  }
  
  const gaps = VALID_CANVAS_SECTIONS.filter(s => sections[s].length === 0)
  if (gaps.length > 0) {
    lines.push(`\nGaps (sections with no content): ${gaps.join(', ')}`)
  }
  
  return lines.join('\n')
}

// ─── Brief Generation ──────────────────────────────────────────────────────

export function generateBrief(ideaId) {
  const idea = getIdea(ideaId)
  if (!idea) throw new NotFoundError('Idea', ideaId)

  const { sections, completionPct } = getCanvasState(ideaId)

  // Check minimum sections
  const filledSections = VALID_CANVAS_SECTIONS.filter(s => sections[s].length > 0)
  if (filledSections.length < 4) {
    throw new ValidationError(`Brief requires at least 4 canvas sections filled. Currently: ${filledSections.length}`)
  }

  // Check for blocking questions
  const blockingQuestions = (sections.questions || []).filter(q => q.blocking)
  if (blockingQuestions.length > 0) {
    throw new ValidationError(`Cannot generate brief: ${blockingQuestions.length} blocking question(s) remain`)
  }
  
  // Build brief content
  const briefContent = {
    name: (sections.name && sections.name.length === 1) ? sections.name[0].content : idea.name,
    description: sections.description.map(i => i.content).join('\n'),
    problem: sections.problem.map(i => i.content).join('\n'),
    targetUsers: sections.users.map(i => i.content).join('\n'),
    features: {
      must: sections.features.filter(i => i.priority === 'must').map(i => i.content),
      should: sections.features.filter(i => i.priority === 'should').map(i => i.content),
      could: sections.features.filter(i => i.priority === 'could').map(i => i.content),
      wontHave: sections.features.filter(i => !i.priority || !['must', 'should', 'could'].includes(i.priority)).map(i => i.content),
    },
    techStack: sections.tech.map(i => i.content).join('\n'),
    constraints: sections.constraints.map(i => i.content).join('\n'),
    risks: sections.risks.map(i => ({ text: i.content, severity: i.severity || 'medium' })),
    successMetrics: sections.metrics.map(i => i.content).join('\n'),
    decisions: sections.decisions.map(i => ({ text: i.content, rationale: i.rationale || '' })),
    openQuestions: sections.questions.filter(q => !q.blocking).map(i => i.content),
    completionPct,
    generatedAt: new Date().toISOString(),
  }
  
  // Get next version number
  const maxVersion = briefRepo.maxVersionByIdeaId(ideaId)
  const version = (maxVersion?.max_v ?? 0) + 1

  const id = randomUUID()
  const now = new Date().toISOString()
  briefRepo.create({
    id, idea_id: ideaId, version, status: 'draft',
    content_json: JSON.stringify(briefContent), created_at: now,
  })

  // Update idea status
  ideaRepo.markBriefed(ideaId)

  // Trigger impact assessment if this is v2+ and project has tasks
  if (version > 1 && idea.project_id) {
    try {
      const prevBrief = briefRepo.findByIdeaIdAndVersion(ideaId, version - 1)
      const taskCount = taskRepo.countByProject(idea.project_id)
      if (prevBrief && taskCount.count > 0) {
        createImpactAssessment(idea.project_id, prevBrief.id, id)
      }
    } catch (err) {
      console.error('[IdeasService] Impact assessment creation failed:', err.message)
    }
  }

  return { id, version, content: briefContent }
}

export function getBrief(briefId) {
  const brief = briefRepo.findById(briefId)
  if (!brief) return null
  return { ...brief, content: JSON.parse(brief.content_json) }
}

export function approveBrief(briefId) {
  briefRepo.approve(briefId)

  // Create project with full DevOps fields (slug, description, tech_stack)
  const project = createProjectFromBrief(briefId)
  if (!project) return null

  return { brief: getBrief(briefId), projectId: project.id }
}

export function getLatestBrief(ideaId) {
  const brief = briefRepo.findLatestByIdeaId(ideaId)
  if (!brief) return null
  return { ...brief, content: JSON.parse(brief.content_json) }
}

export function retractBrief(briefId) {
  const brief = briefRepo.findById(briefId)
  if (!brief) throw new NotFoundError('Brief', briefId)
  if (brief.status === 'approved') throw new ValidationError('Cannot retract an approved brief')

  briefRepo.deleteById(briefId)

  // Check if there are other briefs for this idea
  const remaining = briefRepo.countByIdeaId(brief.idea_id)
  if (remaining.count === 0) {
    ideaRepo.resetToExploring(brief.idea_id)
  }

  return { deleted: true, ideaId: brief.idea_id }
}

export { VALID_CANVAS_SECTIONS }
