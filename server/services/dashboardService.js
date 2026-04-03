/**
 * @module server/services/dashboardService
 * CEO dashboard aggregates — stats, pending approvals, activity feed.
 * Extracted from projectService.js (R31).
 */
import * as projectRepo from '../repos/projectRepo.js'
import * as briefRepo from '../repos/briefRepo.js'
import * as ideaRepo from '../repos/ideaRepo.js'
import * as auditRepo from '../repos/auditRepo.js'

/**
 * Get dashboard summary stats — project counts, pending approvals, token spend.
 */
export function getDashboardStats() {
  const projects = projectRepo.countActive()
  const activeProjects = projectRepo.countByStatus('active')

  // Pending approvals = briefs in draft + pending gate advances
  const pendingBriefs = briefRepo.countDrafts()
  const pendingGates = auditRepo.countPendingGates()

  // Ideas being explored
  const exploringIdeas = ideaRepo.countExploring()

  // Total spend
  const totalSpend = projectRepo.totalSpend()
  const totalBudget = projectRepo.totalBudget()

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
  const briefs = briefRepo.listDraftsWithIdea()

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
  // Combine idea messages, brief events, and project updates into a timeline
  const activities = []

  // Recent idea conversations
  const recentMessages = ideaRepo.listRecentWithIdea(limit)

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
  const recentBriefs = briefRepo.listRecentWithIdea(limit)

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
