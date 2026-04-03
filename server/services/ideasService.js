/**
 * Ideas Lab service — CRUD for ideas, messages, canvas items, and brief generation.
 */

import { getDb } from '../db/sqlite.js'
import { createProjectFromBrief } from './projectService.js'
import { createAssessment as createImpactAssessment } from './impactService.js'
import { randomUUID } from 'node:crypto'

// ─── Ideas ─────────────────────────────────────────────────────────────────

export function listIdeas() {
  const db = getDb()
  const ideas = db.prepare(`
    SELECT i.*,
      (SELECT COUNT(*) FROM canvas_items ci WHERE ci.idea_id = i.id) as canvas_count,
      (SELECT COUNT(DISTINCT ci.section) FROM canvas_items ci WHERE ci.idea_id = i.id) as sections_filled
    FROM ideas i
    WHERE i.archived_at IS NULL
    ORDER BY i.updated_at DESC
  `).all()
  return ideas
}

export function getIdea(id) {
  const db = getDb()
  return db.prepare('SELECT * FROM ideas WHERE id = ?').get(id) || null
}

export function createIdea(name) {
  const db = getDb()
  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO ideas (id, name, status, created_at, updated_at)
    VALUES (?, ?, 'exploring', ?, ?)
  `).run(id, name, now, now)
  return getIdea(id)
}

export function updateIdea(id, updates) {
  const db = getDb()
  const allowed = ['name', 'status', 'summary', 'project_id']
  const sets = []
  const values = []
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`${key} = ?`)
      values.push(updates[key])
    }
  }
  if (sets.length === 0) return getIdea(id)
  sets.push("updated_at = datetime('now')")
  values.push(id)
  db.prepare(`UPDATE ideas SET ${sets.join(', ')} WHERE id = ?`).run(...values)
  return getIdea(id)
}

export function deleteIdea(id) {
  const db = getDb()
  db.prepare("DELETE FROM ideas WHERE id = ?").run(id)
}

/** Duplicate an idea: clones the idea row + all canvas items (no messages, no brief). */
export function duplicateIdea(sourceId) {
  const db = getDb()
  const source = getIdea(sourceId)
  if (!source) throw new Error('Source idea not found')

  // Determine next number suffix for the name
  const baseName = source.name.replace(/\s+\d+$/, '') // strip trailing number if present
  const existing = db.prepare(
    "SELECT name FROM ideas WHERE archived_at IS NULL AND (name = ? OR name LIKE ? || ' %')"
  ).all(baseName, baseName)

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
  db.prepare(`
    INSERT INTO ideas (id, name, status, created_at, updated_at)
    VALUES (?, ?, 'exploring', ?, ?)
  `).run(newId, newName, now, now)

  // Clone all canvas items
  const canvasItems = getCanvasItems(sourceId)
  const insertCanvas = db.prepare(`
    INSERT INTO canvas_items (id, idea_id, section, content, sort_order, priority, severity, blocking, rationale, source_message_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, datetime('now'), datetime('now'))
  `)

  const cloneAll = db.transaction(() => {
    for (const item of canvasItems) {
      insertCanvas.run(
        randomUUID(), newId, item.section, item.content, item.sort_order,
        item.priority, item.severity, item.blocking, item.rationale
      )
    }
  })
  cloneAll()

  return getIdea(newId)
}

// ─── Messages ──────────────────────────────────────────────────────────────

export function getMessages(ideaId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM idea_messages 
    WHERE idea_id = ? 
    ORDER BY created_at ASC
  `).all(ideaId)
}

export function addMessage(ideaId, role, content, metaJson = null) {
  const db = getDb()
  const id = randomUUID()
  db.prepare(`
    INSERT INTO idea_messages (id, idea_id, role, content, created_at, meta_json)
    VALUES (?, ?, ?, ?, datetime('now'), ?)
  `).run(id, ideaId, role, content, metaJson ? JSON.stringify(metaJson) : null)
  // Touch idea updated_at
  db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(ideaId)
  return db.prepare('SELECT * FROM idea_messages WHERE id = ?').get(id)
}

// ─── Canvas Items ──────────────────────────────────────────────────────────

const VALID_SECTIONS = [
  'name', 'description', 'problem', 'users', 'features', 'tech', 'constraints',
  'risks', 'metrics', 'decisions', 'questions'
]

export function getCanvasItems(ideaId) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM canvas_items
    WHERE idea_id = ?
    ORDER BY section, sort_order ASC
  `).all(ideaId)
}

export function getCanvasState(ideaId) {
  const items = getCanvasItems(ideaId)
  const sections = {}
  for (const section of VALID_SECTIONS) {
    sections[section] = items.filter(i => i.section === section)
  }
  // Calculate completion
  const filledSections = VALID_SECTIONS.filter(s => sections[s].length > 0).length
  const completionPct = Math.round((filledSections / VALID_SECTIONS.length) * 100)
  return { sections, completionPct, filledSections, totalSections: VALID_SECTIONS.length }
}

export function addCanvasItem(ideaId, { section, content, priority, severity, blocking, rationale, sourceMessageId }) {
  if (!VALID_SECTIONS.includes(section)) {
    throw new Error(`Invalid section: ${section}. Must be one of: ${VALID_SECTIONS.join(', ')}`)
  }
  const db = getDb()
  const id = randomUUID()
  // Get next sort order for this section
  const maxOrder = db.prepare(
    'SELECT COALESCE(MAX(sort_order), -1) as max_order FROM canvas_items WHERE idea_id = ? AND section = ?'
  ).get(ideaId, section)
  const sortOrder = (maxOrder?.max_order ?? -1) + 1

  db.prepare(`
    INSERT INTO canvas_items (id, idea_id, section, content, sort_order, priority, severity, blocking, rationale, source_message_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `).run(id, ideaId, section, content, sortOrder, priority || null, severity || null, blocking ? 1 : 0, rationale || null, sourceMessageId || null)
  
  // Touch idea updated_at
  // Sync idea name when canvas 'name' section has exactly 1 item (the decided name)
  if (section === 'name') {
    const nameCount = db.prepare(
      "SELECT COUNT(*) as c FROM canvas_items WHERE idea_id = ? AND section = 'name'"
    ).get(ideaId)
    if (nameCount.c === 1 && content?.trim()) {
      db.prepare("UPDATE ideas SET name = ?, updated_at = datetime('now') WHERE id = ?").run(content.trim(), ideaId)
    }
  }
  db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(ideaId)
  return db.prepare('SELECT * FROM canvas_items WHERE id = ?').get(id)
}

export function updateCanvasItem(id, updates) {
  const db = getDb()
  const allowed = ['content', 'section', 'sort_order', 'priority', 'severity', 'blocking', 'rationale']
  const sets = []
  const values = []
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`${key} = ?`)
      values.push(key === 'blocking' ? (updates[key] ? 1 : 0) : updates[key])
    }
  }
  if (sets.length === 0) return db.prepare('SELECT * FROM canvas_items WHERE id = ?').get(id)
  sets.push("updated_at = datetime('now')")
  values.push(id)
  db.prepare(`UPDATE canvas_items SET ${sets.join(', ')} WHERE id = ?`).run(...values)
  
  // Touch parent idea updated_at
  const item = db.prepare('SELECT idea_id FROM canvas_items WHERE id = ?').get(id)
  if (item) {
    db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(item.idea_id)
  }
  // Sync idea name when canvas 'name' section has exactly 1 item (the decided name)
  if (item && updates.content?.trim()) {
    const fullItem = db.prepare('SELECT section, sort_order FROM canvas_items WHERE id = ?').get(id)
    if (fullItem?.section === 'name') {
      const nameCount = db.prepare(
        "SELECT COUNT(*) as c FROM canvas_items WHERE idea_id = ? AND section = 'name'"
      ).get(item.idea_id)
      if (nameCount.c === 1) {
        db.prepare("UPDATE ideas SET name = ?, updated_at = datetime('now') WHERE id = ?").run(updates.content.trim(), item.idea_id)
      }
    }
  }
  return db.prepare('SELECT * FROM canvas_items WHERE id = ?').get(id)
}

export function deleteCanvasItem(id) {
  const db = getDb()
  const item = db.prepare('SELECT idea_id FROM canvas_items WHERE id = ?').get(id)
  db.prepare('DELETE FROM canvas_items WHERE id = ?').run(id)
  if (item) {
    db.prepare("UPDATE ideas SET updated_at = datetime('now') WHERE id = ?").run(item.idea_id)
  }
}

// ─── Canvas State for System Prompt ────────────────────────────────────────

/** Build a compact text representation of canvas state for system prompt injection */
export function buildCanvasStateForPrompt(ideaId) {
  const { sections, completionPct } = getCanvasState(ideaId)
  const lines = [`Canvas completion: ${completionPct}%\n`]
  
  for (const section of VALID_SECTIONS) {
    const items = sections[section]
    if (items.length === 0) {
      lines.push(`${section}: (empty)`)
    } else {
      lines.push(`${section}:`)
      for (const item of items) {
        let line = `  - ${item.content}`
        if (item.priority) line += ` [${item.priority}]`
        if (item.severity) line += ` [severity: ${item.severity}]`
        if (item.blocking) line += ` [BLOCKING]`
        lines.push(line)
      }
    }
  }
  
  const gaps = VALID_SECTIONS.filter(s => sections[s].length === 0)
  if (gaps.length > 0) {
    lines.push(`\nGaps (sections with no content): ${gaps.join(', ')}`)
  }
  
  return lines.join('\n')
}

// ─── Brief Generation ──────────────────────────────────────────────────────

export function generateBrief(ideaId) {
  const db = getDb()
  const idea = getIdea(ideaId)
  if (!idea) throw new Error('Idea not found')
  
  const { sections, completionPct } = getCanvasState(ideaId)
  
  // Check minimum sections
  const filledSections = VALID_SECTIONS.filter(s => sections[s].length > 0)
  if (filledSections.length < 4) {
    throw new Error(`Brief requires at least 4 canvas sections filled. Currently: ${filledSections.length}`)
  }
  
  // Check for blocking questions
  const blockingQuestions = (sections.questions || []).filter(q => q.blocking)
  if (blockingQuestions.length > 0) {
    throw new Error(`Cannot generate brief: ${blockingQuestions.length} blocking question(s) remain`)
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
  const maxVersion = db.prepare(
    'SELECT COALESCE(MAX(version), 0) as max_v FROM briefs WHERE idea_id = ?'
  ).get(ideaId)
  const version = (maxVersion?.max_v ?? 0) + 1
  
  const id = randomUUID()
  db.prepare(`
    INSERT INTO briefs (id, idea_id, version, status, content_json, created_at)
    VALUES (?, ?, ?, 'draft', ?, datetime('now'))
  `).run(id, ideaId, version, JSON.stringify(briefContent))
  
  // Update idea status
  db.prepare("UPDATE ideas SET status = 'briefed', updated_at = datetime('now') WHERE id = ?").run(ideaId)
  
  // Trigger impact assessment if this is v2+ and project has tasks
  if (version > 1 && idea.project_id) {
    try {
      const prevBrief = db.prepare(
        'SELECT id FROM briefs WHERE idea_id = ? AND version = ? LIMIT 1'
      ).get(ideaId, version - 1)
      const taskCount = db.prepare(
        'SELECT COUNT(*) as count FROM tasks WHERE project_id = ?'
      ).get(idea.project_id)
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
  const db = getDb()
  const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get(briefId)
  if (!brief) return null
  return { ...brief, content: JSON.parse(brief.content_json) }
}

export function approveBrief(briefId) {
  const db = getDb()
  db.prepare(`
    UPDATE briefs SET status = 'approved', approved_at = datetime('now'), approved_by = 'CEO'
    WHERE id = ?
  `).run(briefId)

  // Create project with full DevOps fields (slug, description, tech_stack)
  const project = createProjectFromBrief(briefId)
  if (!project) return null

  return { brief: getBrief(briefId), projectId: project.id }
}

export function getLatestBrief(ideaId) {
  const db = getDb()
  const brief = db.prepare('SELECT * FROM briefs WHERE idea_id = ? ORDER BY version DESC LIMIT 1').get(ideaId)
  if (!brief) return null
  return { ...brief, content: JSON.parse(brief.content_json) }
}

export function retractBrief(briefId) {
  const db = getDb()
  const brief = db.prepare('SELECT * FROM briefs WHERE id = ?').get(briefId)
  if (!brief) throw new Error('Brief not found')
  if (brief.status === 'approved') throw new Error('Cannot retract an approved brief')

  db.prepare('DELETE FROM briefs WHERE id = ?').run(briefId)

  // Check if there are other briefs for this idea
  const remaining = db.prepare('SELECT COUNT(*) as count FROM briefs WHERE idea_id = ?').get(brief.idea_id)
  if (remaining.count === 0) {
    db.prepare("UPDATE ideas SET status = 'exploring', updated_at = datetime('now') WHERE id = ?").run(brief.idea_id)
  }

  return { deleted: true, ideaId: brief.idea_id }
}

export { VALID_SECTIONS }
