/**
 * @module dex/readTools
 * Read-only query helpers Dex uses to reason about system state. Per spec 04
 * §2.14 these bypass the ledger wrapper entirely — no gating, no audit rows.
 * They're plain service wrappers returning structured data ready to feed into
 * a prompt or render in Dex HQ.
 *
 * Exposed via /api/dex/read/* so the OC-side Dex agent can fetch whatever it
 * needs without opening many different routes.
 *
 * Spec: docs/dex/04-tools-and-ledger.md §2.14
 */
import { getDb } from '../../db/sqlite.js'
import * as projectService from '../projectService.js'
import * as taskService from '../taskService.js'
import * as taskRunner from '../taskRunnerService.js'
import * as proposalService from '../proposalService.js'
import * as orchestrator from '../orchestratorService.js'
import * as workQueue from '../workQueueService.js'
import * as activityFeed from '../activityFeedService.js'
import * as scanRunService from '../scanRunService.js'
import * as scanProfileService from '../scanProfileService.js'
import * as gateService from '../gateService.js'
import * as osDefinitionService from '../osDefinitionService.js'
import * as briefService from '../briefService.js'
import * as ideasService from '../ideasService.js'
import * as stageSettingsService from '../stageSettingsService.js'
import * as ledger from './ledger.js'
import * as forecast from '../creditsForecastService.js'
import * as approvalsService from './approvalsService.js'
import * as memoryService from './memoryService.js'
import { readTranscript } from '../transcriptService.js'

// ─── Projects ──────────────────────────────────────────────────────────────

export function listProjects(filters = {}) {
  return projectService.listProjects(filters)
}

export function readProject(id) {
  return projectService.getProject(id)
}

export function readProjectWithDetails(id) {
  return projectService.getProjectWithDetails(id)
}

/**
 * Full health snapshot for "how's project X doing?" — rolls up stages, tasks,
 * deliverables, pipeline status, cost burn, active sub-agents, recent activity.
 * The single endpoint Dex hits to answer operational questions.
 */
export function readProjectSnapshot(projectId) {
  const project = projectService.getProject(projectId)
  if (!project) return null

  const db = getDb()
  const tasksByStatus = db.prepare(
    `SELECT status, COUNT(*) as n FROM tasks WHERE project_id = ? GROUP BY status`
  ).all(projectId).reduce((acc, r) => { acc[r.status] = r.n; return acc }, {})

  const tasksByStage = db.prepare(
    `SELECT stage, COUNT(*) as n FROM tasks WHERE project_id = ? GROUP BY stage`
  ).all(projectId).reduce((acc, r) => { acc[r.stage] = r.n; return acc }, {})

  const pipelineStatus = safe(() => taskRunner.getPipelineStatus(projectId))
  const pipelineRuns = safe(() => taskRunner.getPipelineRuns(projectId))
  const stageSettings = safe(() => stageSettingsService.getStageSettings(projectId))
  const buildEngine = safe(() => projectService.getBuildEngine(projectId))

  const recentActivity = safe(() => activityFeed.getActivityFeed({ project_id: projectId, limit: 20 })?.items || [])
  const pendingGate = safe(() => gateService.validateAdvancement(projectId))
  const latestBrief = db.prepare(
    `SELECT id, version, status, created_at FROM briefs WHERE project_id = ? ORDER BY version DESC LIMIT 1`
  ).get(projectId)

  const costBurn = db.prepare(
    `SELECT COALESCE(SUM(actual_cost_usd), 0) as total FROM work_queue WHERE project_id = ?`
  ).get(projectId)

  return {
    project,
    autonomy_mode: project.dex_autonomy_mode || 'manual',
    tasks: { by_status: tasksByStatus, by_stage: tasksByStage, total: Object.values(tasksByStatus).reduce((a, b) => a + b, 0) },
    pipeline: { status: pipelineStatus, runs: pipelineRuns?.slice(0, 5) },
    stage_settings: stageSettings,
    build_engine: buildEngine,
    pending_gate: pendingGate,
    latest_brief: latestBrief,
    cost_burn_usd: costBurn?.total || 0,
    recent_activity: recentActivity || [],
  }
}

// ─── Tasks ─────────────────────────────────────────────────────────────────

export function listTasks(filters = {}) { return taskService.listTasks(filters) }
export function readTask(id) { return taskService.getTask(id) }
export function getNextRunnableTask(projectId, stage) {
  return taskService.getNextRunnableTask(projectId, stage)
}
export function readTaskTranscript(taskId, attempt = null) {
  return safe(() => readTranscript(taskId, attempt))
}
export function readTaskAttempts(taskId) {
  return getDb().prepare(
    `SELECT * FROM task_run_attempts WHERE task_id = ? ORDER BY attempt`
  ).all(taskId)
}

// ─── Pipelines ─────────────────────────────────────────────────────────────

export function readPipelineStatus(projectId) { return safe(() => taskRunner.getPipelineStatus(projectId)) }
export function readPipelineRuns(projectId) { return safe(() => taskRunner.getPipelineRuns(projectId)) }

// ─── Deliverables ──────────────────────────────────────────────────────────

export function listDeliverablesForTask(taskId) {
  return getDb().prepare(`SELECT * FROM deliverables WHERE task_id = ? ORDER BY created_at DESC`).all(taskId)
}
export function listDeliverablesForProject(projectId) {
  return getDb().prepare(`SELECT * FROM deliverables WHERE project_id = ? ORDER BY created_at DESC LIMIT 100`).all(projectId)
}
export function readDeliverable(id) { return orchestrator.getDeliverable(id) }

// ─── Proposals ─────────────────────────────────────────────────────────────

export function listProposals(filters = {}) { return proposalService.listProposals(filters) }
export function readProposal(id) { return proposalService.getProposal(id) }
export function proposalStats() { return proposalService.getProposalStats() }
export function recentScanActivity() { return proposalService.getRecentScanActivity() }

// ─── Scans ─────────────────────────────────────────────────────────────────

export function listScanRuns(filters = {}) { return scanRunService.listScanRuns(filters) }
export function readScanRun(id) { return scanRunService.getScanRun(id) }
export function listScanProfiles() { return scanProfileService.listProfiles() }
export function readScanProfile(id) { return scanProfileService.getProfile(id) }

// ─── Gates ─────────────────────────────────────────────────────────────────

export function validateGateReady(projectId) { return gateService.validateAdvancement(projectId) }
export function listPendingGates() { return gateService.getPendingGates() }
export function readGateHistory(projectId) { return gateService.getGateHistory(projectId) }

// ─── Jobs (work_queue) ─────────────────────────────────────────────────────

export function listJobs(filters = {}) { return workQueue.list(filters) }
export function readJob(id) { return workQueue.getById(id) }
export function listRunningJobs() { return workQueue.getRunning() }
export function listUpcomingJobs(startDate, endDate) { return workQueue.getUpcoming(startDate, endDate) }

// ─── Briefs + Ideas ────────────────────────────────────────────────────────

export function listBriefs(projectId) { return briefService.getBriefVersions(projectId) }
export function readBrief(id) { return getDb().prepare('SELECT * FROM briefs WHERE id = ?').get(id) || null }
export function listIdeas() { return ideasService.listIdeas() }
export function readIdea(id) { return ideasService.getIdea(id) }
export function readIdeaCanvas(ideaId) { return ideasService.getCanvasState(ideaId) }
export function readIdeaMessages(ideaId) { return ideasService.getMessages(ideaId) }

// ─── OS Definitions ────────────────────────────────────────────────────────

export function listOsDefinitions(filters = {}) { return osDefinitionService.listDefinitions(filters) }
export function readOsDefinition(id) { return osDefinitionService.getDefinition(id) }
export function readOsDefinitionByKey(key) { return osDefinitionService.getDefinitionByKey(key) }

// ─── Ledger + Approvals + Activity ─────────────────────────────────────────

export function readLedger(filters = {}) { return ledger.list(filters) }
export function readLedgerRow(id) { return ledger.findById(id) }
export function listApprovals(opts = {}) { return approvalsService.list(opts) }
export function readApproval(id) { return approvalsService.findAny(id) }
export function readActivity(filters = {}) { return activityFeed.getActivityFeed(filters) }

// ─── Credits + Forecast ────────────────────────────────────────────────────

export function readCreditsCurrent() { return forecast.listCurrent() }
export function readCreditsForecast(provider, windowLabel = null) { return forecast.computeForecast(provider, windowLabel) }
export function readCreditsHistory(opts) { return forecast.listHistory(opts) }

// ─── Dex Memory ────────────────────────────────────────────────────────────

export function listProjectNotes(opts) { return memoryService.listProjectNotes(opts) }
export function listGlobalNotes(opts) { return memoryService.listGlobalNotes(opts) }

// ─── Stage settings ────────────────────────────────────────────────────────

export function readStageSettings(projectId) { return stageSettingsService.getStageSettings(projectId) }

// ─── Internal ──────────────────────────────────────────────────────────────

function safe(fn) { try { return fn() } catch { return null } }
