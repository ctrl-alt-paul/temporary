/**
 * Dex Read routes — read-only queries for Dex-the-persona (OC agent) to
 * reason about system state. Per spec 04 §2.14 these bypass the ledger
 * wrapper; they're plain service wrappers.
 *
 * @module server/routes/dexRead
 */
import * as readTools from '../services/dex/readTools.js'

/** @param {ReturnType<import('../router.js').createRouter>} router */
export default function register(router) {
  // Projects
  router.get('/api/dex/read/projects', (req, res) => res.json(200, { projects: readTools.listProjects(req.query) }))
  router.get('/api/dex/read/projects/:id', (req, res) => {
    const p = readTools.readProject(req.params.id)
    res.json(p ? 200 : 404, p ? { project: p } : { error: 'not_found' })
  })
  router.get('/api/dex/read/projects/:id/details', (req, res) => {
    const p = readTools.readProjectWithDetails(req.params.id)
    res.json(p ? 200 : 404, p ? { project: p } : { error: 'not_found' })
  })
  router.get('/api/dex/read/projects/:id/snapshot', (req, res) => {
    const snap = readTools.readProjectSnapshot(req.params.id)
    res.json(snap ? 200 : 404, snap ? { snapshot: snap } : { error: 'not_found' })
  })
  router.get('/api/dex/read/projects/:id/stage-settings', (req, res) => {
    res.json(200, { stage_settings: readTools.readStageSettings(req.params.id) })
  })

  // Tasks
  router.get('/api/dex/read/tasks', (req, res) => res.json(200, { tasks: readTools.listTasks(req.query) }))
  router.get('/api/dex/read/tasks/:id', (req, res) => {
    const t = readTools.readTask(req.params.id)
    res.json(t ? 200 : 404, t ? { task: t } : { error: 'not_found' })
  })
  router.get('/api/dex/read/tasks/:id/attempts', (req, res) => res.json(200, { attempts: readTools.readTaskAttempts(req.params.id) }))
  router.get('/api/dex/read/tasks/:id/transcript', (req, res) => {
    res.json(200, { transcript: readTools.readTaskTranscript(req.params.id, req.query.attempt) })
  })
  router.get('/api/dex/read/projects/:id/next-task', (req, res) => {
    res.json(200, { task: readTools.getNextRunnableTask(req.params.id, req.query.stage) })
  })

  // Pipelines
  router.get('/api/dex/read/projects/:id/pipeline', (req, res) => {
    res.json(200, { status: readTools.readPipelineStatus(req.params.id), runs: readTools.readPipelineRuns(req.params.id) })
  })

  // Deliverables
  router.get('/api/dex/read/tasks/:id/deliverables', (req, res) => res.json(200, { deliverables: readTools.listDeliverablesForTask(req.params.id) }))
  router.get('/api/dex/read/projects/:id/deliverables', (req, res) => res.json(200, { deliverables: readTools.listDeliverablesForProject(req.params.id) }))
  router.get('/api/dex/read/deliverables/:id', (req, res) => {
    const d = readTools.readDeliverable(req.params.id)
    res.json(d ? 200 : 404, d ? { deliverable: d } : { error: 'not_found' })
  })

  // Proposals
  router.get('/api/dex/read/proposals', (req, res) => res.json(200, { proposals: readTools.listProposals(req.query) }))
  router.get('/api/dex/read/proposals/:id', (req, res) => {
    const p = readTools.readProposal(req.params.id)
    res.json(p ? 200 : 404, p ? { proposal: p } : { error: 'not_found' })
  })
  router.get('/api/dex/read/proposals/stats', (_req, res) => res.json(200, { stats: readTools.proposalStats() }))

  // Scans
  router.get('/api/dex/read/scan-runs', (req, res) => res.json(200, { runs: readTools.listScanRuns(req.query) }))
  router.get('/api/dex/read/scan-runs/:id', (req, res) => {
    const r = readTools.readScanRun(req.params.id)
    res.json(r ? 200 : 404, r ? { run: r } : { error: 'not_found' })
  })
  router.get('/api/dex/read/scan-profiles', (_req, res) => res.json(200, { profiles: readTools.listScanProfiles() }))

  // Gates
  router.get('/api/dex/read/gates/pending', (_req, res) => res.json(200, { gates: readTools.listPendingGates() }))
  router.get('/api/dex/read/gates/validate/:project_id', (req, res) => res.json(200, { validation: readTools.validateGateReady(req.params.project_id) }))
  router.get('/api/dex/read/gates/history/:project_id', (req, res) => res.json(200, { history: readTools.readGateHistory(req.params.project_id) }))

  // Jobs
  router.get('/api/dex/read/jobs', (req, res) => res.json(200, { jobs: readTools.listJobs(req.query) }))
  router.get('/api/dex/read/jobs/running', (_req, res) => res.json(200, { jobs: readTools.listRunningJobs() }))
  router.get('/api/dex/read/jobs/:id', (req, res) => {
    const j = readTools.readJob(req.params.id)
    res.json(j ? 200 : 404, j ? { job: j } : { error: 'not_found' })
  })

  // Briefs + Ideas
  router.get('/api/dex/read/projects/:id/briefs', (req, res) => res.json(200, { briefs: readTools.listBriefs(req.params.id) }))
  router.get('/api/dex/read/briefs/:id', (req, res) => {
    const b = readTools.readBrief(req.params.id)
    res.json(b ? 200 : 404, b ? { brief: b } : { error: 'not_found' })
  })
  router.get('/api/dex/read/ideas', (_req, res) => res.json(200, { ideas: readTools.listIdeas() }))
  router.get('/api/dex/read/ideas/:id', (req, res) => {
    const i = readTools.readIdea(req.params.id)
    res.json(i ? 200 : 404, i ? { idea: i } : { error: 'not_found' })
  })
  router.get('/api/dex/read/ideas/:id/canvas', (req, res) => res.json(200, { canvas: readTools.readIdeaCanvas(req.params.id) }))
  router.get('/api/dex/read/ideas/:id/messages', (req, res) => res.json(200, { messages: readTools.readIdeaMessages(req.params.id) }))

  // OS defs
  router.get('/api/dex/read/os-definitions', (req, res) => res.json(200, { definitions: readTools.listOsDefinitions(req.query) }))
  router.get('/api/dex/read/os-definitions/:id', (req, res) => {
    const d = readTools.readOsDefinition(req.params.id)
    res.json(d ? 200 : 404, d ? { definition: d } : { error: 'not_found' })
  })

  // Ledger + approvals + activity
  router.get('/api/dex/read/ledger', (req, res) => res.json(200, { rows: readTools.readLedger(req.query) }))
  router.get('/api/dex/read/ledger/:id', (req, res) => {
    const r = readTools.readLedgerRow(req.params.id)
    res.json(r ? 200 : 404, r ? { row: r } : { error: 'not_found' })
  })
  router.get('/api/dex/read/activity', (req, res) => res.json(200, { activity: readTools.readActivity(req.query) }))
  router.get('/api/dex/read/notes/project/:id', (req, res) => {
    res.json(200, { notes: readTools.listProjectNotes({ project_id: req.params.id, ...req.query }) })
  })
  router.get('/api/dex/read/notes/global', (req, res) => res.json(200, { notes: readTools.listGlobalNotes(req.query) }))

  // Budget gates — direct DB read for settings UI (not through toolbelt)
  router.get('/api/dex/read/budget-gates', (_req, res) => {
    const { getDb } = require('../../db/sqlite.js')
    const gates = getDb().prepare('SELECT * FROM dex_budget_gates ORDER BY scope, updated_at DESC').all()
    res.json(200, { gates })
  })
}
