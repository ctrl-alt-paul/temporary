/**
 * Mission Control server entry point.
 * Creates HTTP server, registers all routes via the router, and sets up WebSocket gateway.
 */

import http from 'node:http'
import { initDb, closeDb } from './db/sqlite.js'
import { createRouter } from './router.js'
import { handleUpgrade } from './ws/gateway.js'
import { DB_PATH, MIGRATIONS_DIR, PORT } from './config.js'
import * as taskRunner from './services/taskRunnerService.js'
// Scheduler is manual opt-in — started via POST /api/scan-scheduler/start

// Route registrations
import registerHealth from './routes/health.js'
import registerPsLogs from './routes/psLogs.js'
import registerChatDrafts from './routes/chatDrafts.js'
import registerModels from './routes/models.js'
import registerPrompts from './routes/prompts.js'
import registerAppState from './routes/appState.js'
import registerDevops from './routes/devops.js'
import registerMemory from './routes/memory.js'
import registerIdeas from './routes/ideas.js'
import registerProjectChat from './routes/projectChat.js'
import registerDashboard from './routes/dashboard.js'
import registerPipeline from './routes/pipeline.js'
import registerTasks from './routes/tasks.js'
import registerOrchestrator from './routes/orchestrator.js'
import registerDeliverables from './routes/deliverables.js'
import registerValidation from './routes/validation.js'
import registerEngineering from './routes/engineering.js'
import registerImpact from './routes/impact.js'
import registerGates from './routes/gates.js'
import registerDepartments from './routes/departments.js'
import registerTaskRunner from './routes/taskRunner.js'
import registerGithub from './routes/github.js'
import registerImport from './routes/import.js'
import registerMarketValidation from './routes/marketValidation.js'
import registerManualWork from './routes/manualWork.js'
import registerCosts from './routes/costs.js'
import registerPreview from './routes/preview.js'
import registerProposals from './routes/proposals.js'
import registerScanProfiles from './routes/scanProfiles.js'
import registerScans from './routes/scans.js'
// import registerScanScheduler from './routes/scanScheduler.js' // Replaced by unified scheduler
import registerWorkQueue from './routes/workQueue.js'
import registerActivity from './routes/activity.js'
import registerScheduler from './routes/scheduler.js'
import { startScheduler } from './services/schedulerService.js'
import registerCliWatch from './routes/cliWatch.js'
import registerWorkspace from './routes/workspace.js'
import registerLmStudio from './routes/lmStudio.js'
import registerOllama from './routes/ollama.js'
import registerOsInventory from './routes/osInventory.js'
import registerOsDefinitions from './routes/osDefinitions.js'
import registerOsAdmin from './routes/osAdmin.js'
import registerOsEvidence from './routes/osEvidence.js'
import registerOsWorkflows from './routes/osWorkflows.js'
import registerNotifications from './routes/notifications.js'
import { cleanupOldSessions as cleanupCliWatchSessions, scanForNewSessions as scanCliSessions } from './services/cliWatchService.js'
import { runInventoryImport } from './services/osInventoryImporter.js'
import * as agentConfigService from './services/agentConfigService.js'
import registerDexAgents from './routes/dexAgents.js'
import registerDexLedger from './routes/dexLedger.js'
import registerDexMustBuild from './routes/dexMustBuild.js'
import registerDexSafety from './routes/dexSafety.js'
import registerDexApprovals from './routes/dexApprovals.js'
import registerDexRead from './routes/dexRead.js'
import registerDexMonitors from './routes/dexMonitors.js'
import registerDexInvoke from './routes/dexInvoke.js'
import registerDexHeartbeat from './routes/dexHeartbeat.js'
import registerDexSettings from './routes/dexSettings.js'
import registerDexAuthority from './routes/dexAuthority.js'
import registerProjectScheduling from './routes/projectScheduling.js'
import registerDexSessions from './routes/dexSessions.js'
import registerDexChat from './routes/dexChat.js'
import registerDexChatContext from './routes/dexChatContext.js'
import registerDexPlans from './routes/dexPlans.js'
import registerNotificationsV2 from './routes/notificationsV2.js'
import * as heartbeatService from './services/dex/heartbeatService.js'
import * as monitorService from './services/dex/monitorService.js'
import * as ledgerPruner from './services/dex/ledgerPruner.js'
import * as creditsSnapshotWriter from './services/creditsSnapshotWriter.js'
import * as creditsDailyRollupJob from './services/creditsDailyRollupJob.js'

// ─── Database ────────────────────────────────────────────────────────────────
initDb(DB_PATH, MIGRATIONS_DIR)

// Seed/update managed definitions (idempotent — only creates versions when content changes)
try { runInventoryImport() } catch (err) { console.error('[Importer] Seed failed:', err.message) }

// Phase B — load Dex agent config cache from agent_config table (seeded by migration 056)
try {
  const n = agentConfigService.loadAll()
  console.log(`[DexAgents] Loaded ${n} agent configs`)
} catch (err) { console.error('[DexAgents] Load failed:', err.message) }

// Recover orphaned pipeline runs from before restart
taskRunner.recoverRunningPipelines().catch(err => console.error('[TaskRunner] Recovery failed:', err.message))

// Clean shutdown
process.on('SIGTERM', () => { closeDb(); process.exit(0) })
process.on('SIGINT', () => { closeDb(); process.exit(0) })

// ─── Router + Route Registration ─────────────────────────────────────────────
const router = createRouter()

registerHealth(router)
registerPsLogs(router)
registerChatDrafts(router)
registerModels(router)
registerPrompts(router)
registerAppState(router)
registerDevops(router)
registerMemory(router)
registerIdeas(router)
registerProjectChat(router)
registerDashboard(router)
registerPipeline(router)
registerTasks(router)
registerOrchestrator(router)
registerDeliverables(router)
registerValidation(router)
registerEngineering(router)
registerImpact(router)
registerGates(router)
registerDepartments(router)
registerTaskRunner(router)
registerGithub(router)
registerImport(router)
registerMarketValidation(router)
registerManualWork(router)
registerCosts(router)
registerPreview(router)
registerProposals(router)
registerScanProfiles(router)
registerScans(router)
// registerScanScheduler(router) // Replaced by unified scheduler
registerWorkQueue(router)
registerActivity(router)
registerScheduler(router)
registerCliWatch(router)
registerWorkspace(router)
registerLmStudio(router)
registerOllama(router)
registerOsInventory(router)
registerOsDefinitions(router)
registerOsAdmin(router)
registerOsEvidence(router)
registerOsWorkflows(router)
registerNotifications(router)
registerDexAgents(router)
registerDexLedger(router)
registerDexMustBuild(router)
registerDexSafety(router)
registerDexApprovals(router)
registerDexRead(router)
registerDexMonitors(router)
registerDexInvoke(router)
registerDexHeartbeat(router)
registerDexSettings(router)
registerDexAuthority(router)
registerProjectScheduling(router)
registerDexSessions(router)
registerDexChat(router)
registerDexChatContext(router)
registerDexPlans(router)
registerNotificationsV2(router)

// Auto-start the unified scheduler
startScheduler()

// Phase B — hourly ledger retention tick (90 day default, configurable via dex_settings)
ledgerPruner.start()

// Phase B — 5-minute credits snapshot writer feeding budget gate forecast
creditsSnapshotWriter.start()

// Phase E §11 — hourly tick that runs the credits_daily summariser once
// per day (watermark in dex_settings.credits_daily_last_run_at). Also
// prunes raw snapshots past credits_snapshot_retention_days.
creditsDailyRollupJob.start()

// Phase B.3 — 30-second monitor runner (time budgets, credits thresholds,
// project completion, task failures → fires ledgered tool calls)
monitorService.start()

// Phase B.4 — Dex heartbeat (5s event poll + system monitor reconciliation
// + sleep/wake + pulse strip state). Runs alongside monitor runner; heartbeat
// handles fast event detection while monitors handle condition-based watching.
heartbeatService.start()

// CLI watch session cleanup (on startup + hourly)
cleanupCliWatchSessions()
setInterval(cleanupCliWatchSessions, 60 * 60 * 1000)
// Auto-detect new CLI session files every 3 seconds
setInterval(scanCliSessions, 1000)

// ─── HTTP Server ─────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const matched = await router.handle(req, res)
  if (!matched) {
    res.writeHead(404)
    res.end()
  }
})

// ─── WebSocket ───────────────────────────────────────────────────────────────
handleUpgrade(server)

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Project Studio] WebSocket proxy on ws://0.0.0.0:${PORT}/gateway-ws`)
  console.log(`[Project Studio] HTTP API on http://0.0.0.0:${PORT}/api/ (prompts, app-state, health)`)
})
