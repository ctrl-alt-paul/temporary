/**
 * @module canvasRepo
 * Repository for canvas_items and project_chat_canvas table queries.
 * Handles both Ideas Lab canvas and Project Chat canvas operations.
 */
import { getDb } from '../db/sqlite.js'

// ─── Generic canvas operations (shared by both tables) ─────────────────────

function getItems(table, where, params, db = getDb()) {
  return db.prepare(`SELECT * FROM ${table} ${where} ORDER BY section, sort_order ASC`).all(...params)
}

function getItem(table, id, db = getDb()) {
  return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
}

function getMaxSortOrder(table, foreignKey, parentId, section, db = getDb()) {
  return db.prepare(
    `SELECT COALESCE(MAX(sort_order), -1) as max_order FROM ${table} WHERE ${foreignKey} = ? AND section = ?`
  ).get(parentId, section)
}

function insertItem(table, fields, db = getDb()) {
  const cols = Object.keys(fields)
  const vals = Object.values(fields)
  const placeholders = cols.map(() => '?').join(', ')
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals)
}

function updateItemById(table, id, updates, db = getDb()) {
  const keys = Object.keys(updates)
  if (keys.length === 0) return
  const sets = keys.map(k => `${k} = ?`)
  const vals = keys.map(k => updates[k])
  db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
}

function deleteItemById(table, id, db = getDb()) {
  db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
}

function getParentId(table, foreignKey, id, db = getDb()) {
  return db.prepare(`SELECT ${foreignKey} FROM ${table} WHERE id = ?`).get(id)
}

// ─── Ideas Lab canvas (canvas_items table) ─────────────────────────────────

export function findByIdeaId(ideaId, db = getDb()) {
  return getItems('canvas_items', 'WHERE idea_id = ?', [ideaId], db)
}

export function findCanvasItem(id, db = getDb()) {
  return getItem('canvas_items', id, db)
}

export function getCanvasMaxSortOrder(ideaId, section, db = getDb()) {
  return getMaxSortOrder('canvas_items', 'idea_id', ideaId, section, db)
}

export function createCanvasItem(fields, db = getDb()) {
  insertItem('canvas_items', fields, db)
}

export function updateCanvasItem(id, updates, db = getDb()) {
  updateItemById('canvas_items', id, updates, db)
}

export function deleteCanvasItem(id, db = getDb()) {
  deleteItemById('canvas_items', id, db)
}

export function getCanvasItemParent(id, db = getDb()) {
  return getParentId('canvas_items', 'idea_id', id, db)
}

export function countCanvasItemsBySection(ideaId, section, db = getDb()) {
  return db.prepare('SELECT COUNT(*) as c FROM canvas_items WHERE idea_id = ? AND section = ?').get(ideaId, section)
}

export function getCanvasItemContext(id, db = getDb()) {
  return db.prepare('SELECT idea_id, section FROM canvas_items WHERE id = ?').get(id)
}

export function countNewerCanvasItems(ideaId, sinceDate, db = getDb()) {
  return db.prepare(
    'SELECT COUNT(*) as count FROM canvas_items WHERE idea_id = ? AND (created_at > ? OR updated_at > ?)'
  ).get(ideaId, sinceDate, sinceDate)
}

// ─── Project Chat canvas (project_chat_canvas table) ───────────────────────

export function findByProjectId(projectId, db = getDb()) {
  return getItems('project_chat_canvas', 'WHERE project_id = ?', [projectId], db)
}

export function findActiveByProjectId(projectId, db = getDb()) {
  return getItems('project_chat_canvas', 'WHERE project_id = ? AND applied_at IS NULL', [projectId], db)
}

export function findAppliedByProjectId(projectId, db = getDb()) {
  return db.prepare(
    'SELECT * FROM project_chat_canvas WHERE project_id = ? AND applied_at IS NOT NULL ORDER BY applied_at DESC'
  ).all(projectId)
}

export function findProjectCanvasItem(id, db = getDb()) {
  return getItem('project_chat_canvas', id, db)
}

export function getProjectCanvasMaxSortOrder(projectId, section, db = getDb()) {
  return getMaxSortOrder('project_chat_canvas', 'project_id', projectId, section, db)
}

export function createProjectCanvasItem(fields, db = getDb()) {
  insertItem('project_chat_canvas', fields, db)
}

export function updateProjectCanvasItem(id, updates, db = getDb()) {
  updateItemById('project_chat_canvas', id, updates, db)
}

export function deleteProjectCanvasItem(id, db = getDb()) {
  deleteItemById('project_chat_canvas', id, db)
}

export function getProjectCanvasItemParent(id, db = getDb()) {
  return getParentId('project_chat_canvas', 'project_id', id, db)
}
