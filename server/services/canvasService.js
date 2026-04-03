// Canvas CRUD factory — shared logic for Ideas Lab and Project Chat canvas items.

import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'node:crypto'

/**
 * Create table-specific canvas CRUD operations.
 *
 * @param {Object} config
 * @param {string} config.table - DB table name ('canvas_items' or 'project_chat_canvas')
 * @param {string} config.foreignKey - Foreign key column ('idea_id' or 'project_id')
 * @param {string[]} config.validSections - Allowed section names
 * @param {string[]} [config.extraInsertCols] - Additional columns for INSERT (e.g. ['priority', 'severity'])
 * @param {string[]} [config.extraUpdateCols] - Additional columns for UPDATE
 * @param {string[]} [config.booleanCols] - Columns that need boolean→integer conversion
 * @param {string} [config.activeFilter] - Optional WHERE clause for active items (e.g. 'applied_at IS NULL')
 * @param {Object} [config.hooks] - Lifecycle hooks { afterAdd, afterUpdate, afterDelete }
 * @returns {{ getItems, getItem, addItem, updateItem, deleteItem }}
 */
export function createCanvasCrud(config) {
  const {
    table,
    foreignKey,
    validSections,
    extraInsertCols = [],
    extraUpdateCols = [],
    booleanCols = [],
    activeFilter,
    hooks = {},
  } = config

  const boolSet = new Set(booleanCols)

  /**
   * Get all active items for a parent, ordered by section then sort_order.
   * @param {string} parentId
   */
  function getItems(parentId) {
    const db = getDb()
    const where = activeFilter
      ? `WHERE ${foreignKey} = ? AND ${activeFilter}`
      : `WHERE ${foreignKey} = ?`
    return db.prepare(`SELECT * FROM ${table} ${where} ORDER BY section, sort_order ASC`).all(parentId)
  }

  /**
   * Get a single item by ID.
   * @param {string} id
   */
  function getItem(id) {
    const db = getDb()
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
  }

  /**
   * Add a new canvas item.
   * @param {string} parentId
   * @param {Object} fields - Must include section and content
   * @returns {Object} The inserted row
   */
  function addItem(parentId, fields) {
    const { section, content, sourceMessageId } = fields
    if (!validSections.includes(section)) {
      throw new Error(`Invalid section: ${section}. Must be one of: ${validSections.join(', ')}`)
    }
    const db = getDb()
    const id = randomUUID()
    const maxOrder = db.prepare(
      `SELECT COALESCE(MAX(sort_order), -1) as max_order FROM ${table} WHERE ${foreignKey} = ? AND section = ?`
    ).get(parentId, section)
    const sortOrder = (maxOrder?.max_order ?? -1) + 1

    // Build column list and values
    const baseCols = ['id', foreignKey, 'section', 'content', 'sort_order', 'source_message_id', 'created_at', 'updated_at']
    const baseVals = [id, parentId, section, content, sortOrder, sourceMessageId || null]
    const extraVals = extraInsertCols.map(col =>
      boolSet.has(col) ? (fields[col] ? 1 : 0) : (fields[col] || null)
    )
    const allCols = [...baseCols, ...extraInsertCols]
    const allVals = [...baseVals, ...extraVals]
    const placeholders = allCols.map(c => (c === 'created_at' || c === 'updated_at') ? "datetime('now')" : '?')

    // Filter out created_at/updated_at from values since they use datetime('now')
    const insertVals = allVals

    db.prepare(
      `INSERT INTO ${table} (${allCols.join(', ')}) VALUES (${placeholders.join(', ')})`
    ).run(...insertVals)

    const item = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
    hooks.afterAdd?.(parentId, item)
    return item
  }

  /**
   * Update an existing canvas item.
   * @param {string} id
   * @param {Object} updates
   * @returns {Object} The updated row
   */
  function updateItem(id, updates) {
    const db = getDb()
    const allowed = ['content', 'section', 'sort_order', ...extraUpdateCols]
    const sets = []
    const values = []
    for (const key of allowed) {
      if (updates[key] !== undefined) {
        sets.push(`${key} = ?`)
        values.push(boolSet.has(key) ? (updates[key] ? 1 : 0) : updates[key])
      }
    }
    if (sets.length === 0) return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
    sets.push("updated_at = datetime('now')")
    values.push(id)
    db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...values)

    hooks.afterUpdate?.(id, updates)
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
  }

  /**
   * Delete a canvas item by ID.
   * @param {string} id
   */
  function deleteItem(id) {
    const db = getDb()
    const item = db.prepare(`SELECT ${foreignKey} FROM ${table} WHERE id = ?`).get(id)
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
    const parentId = item?.[foreignKey]
    hooks.afterDelete?.(parentId)
  }

  return { getItems, getItem, addItem, updateItem, deleteItem }
}
