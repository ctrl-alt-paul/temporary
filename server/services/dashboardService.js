/**
 * @module server/services/dashboardService
 * CEO dashboard aggregates — stats, pending approvals, activity feed.
 * Extracted from projectService.js (R31).
 */
import { getDb } from '../db/sqlite.js'

/**
 * Get dashboard summary stats — project counts, pending approvals, token spend.
 */
export function getDashboardStats() {
  const db = getDb()

  const projects = db.prepare("SELECT COUNT(*) as count FROM projects WHERE status != 'archived'").get()
  const activeProjects = db.prepare("SELECT COUNT(*) as count FROM projects WHERE status = 'active'").get()

  // Pending approvals = briefs in draft + pending gate advances
  const pendingBriefs = db.prepare("SELECT COUNT(*) as count FROM briefs WHERE status = 'draft'").get()
  const pendingGates = db.prepare('SELECT COUNT(*) as count FROM audit_log WHERE event_type = ? AND metadata_json LIKE ?').get('GATE_ADVANCE_REQUESTED', '%"pending":true%')

  // Ideas being explored
  const exploringIdeas = db.prepare("SELECT COUNT(*) as count FROM ideas WHERE status = 'exploring'").get()

  // Total spend
  const totalSpend = db.prepare('SELECT COALESCE(SUM(token_spent), 0) as total FROM projects').get()
  const totalBudget = db.prepare('SELECT COALESCE(SUM(token_budget), 0) as total FROM projects WHERE token_budget IS NOT NULL').get()

  return {
    totalProjects: projects.count,
    activeProjects: activeProjects.count,
    pendingApprovals: pendingBriefs.count + (pendingGates?.count ?? 0),
    exploringIdeas: exploringIdeas.count,
    tokenSpent: totalSpend.total,
    tokenBudget: totalBudget.total,
  }
}

/**
 * Get pending approvals — draft briefs awaiting CEO review.
 */
export function getPendingApprovals() {
  const db = getDb()

  // Draft briefs awaiting CEO approval
  const briefs = db.prepare(`
    SELECT b.id, b.idea_id, b.version, b.status, b.created_at, b.content_json,
           i.name as idea_name
    FROM briefs b
    JOIN ideas i ON i.id = b.idea_id
    WHERE b.status = 'draft'
    ORDER BY b.created_at ASC
  `).all()

  return briefs.map(b => ({
    id: b.id,
    type: 'brief',
    ideaId: b.idea_id,
    ideaName: b.idea_name,
    version: b.version,
    createdAt: b.created_at,
    content: JSON.parse(b.content_json),
  }))
}

/**
 * Get recent activity — idea messages, brief events combined into a timeline.
 */
export function getRecentActivity(limit = 20) {
  const db = getDb()

  // Combine idea messages, brief events, and project updates into a timeline
  const activities = []

  // Recent idea conversations
  const recentMessages = db.prepare(`
    SELECT im.id, im.idea_id, im.role, im.content, im.created_at, i.name as idea_name
    FROM idea_messages im
    JOIN ideas i ON i.id = im.idea_id
    ORDER BY im.created_at DESC
    LIMIT ?
  `).all(limit)

  for (const msg of recentMessages) {
    activities.push({
      id: msg.id,
      type: 'idea_message',
      ideaId: msg.idea_id,
      ideaName: msg.idea_name,
      role: msg.role,
      content: msg.content.length > 120 ? msg.content.slice(0, 120) + '\u2026' : msg.content,
      createdAt: msg.created_at,
    })
  }

  // Recent briefs
  const recentBriefs = db.prepare(`
    SELECT b.id, b.idea_id, b.status, b.created_at, b.approved_at, i.name as idea_name
    FROM briefs b
    JOIN ideas i ON i.id = b.idea_id
    ORDER BY b.created_at DESC
    LIMIT ?
  `).all(limit)

  for (const b of recentBriefs) {
    activities.push({
      id: b.id,
      type: 'brief',
      ideaId: b.idea_id,
      ideaName: b.idea_name,
      status: b.status,
      content: b.status === 'approved' ? 'Brief approved' : 'Brief generated',
      createdAt: b.approved_at || b.created_at,
    })
  }

  // Sort by date descending and take limit
  activities.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  return activities.slice(0, limit)
}
