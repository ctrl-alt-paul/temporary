/**
 * Gateway WebSocket proxy — browser connects here; we connect to OpenClaw (with device auth).
 * Also serves HTTP API for prompts and app-state (settings + chat last). All under app folder.
 */

import http from 'node:http'
import { WebSocketServer } from 'ws'
import WebSocket from 'ws'
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { signChallenge } from './deviceIdentity.js'
import pty from "node-pty"
import * as data from './configStore.js'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { readFileSync as readFileSync_ } from 'node:fs'
import { join, resolve, normalize } from 'node:path'
import { homedir } from 'node:os'
import { initDb, getDb, closeDb } from './db/sqlite.js'
import * as ideas from './services/ideasService.js'
import { parseCanvasExtractions, buildIdeasLabSystemPrompt, VALID_CANVAS_SECTIONS as CANVAS_SECTIONS } from './services/canvasExtractor.js'
import * as projectChat from './services/projectChatService.js'
import { parseProjectChatExtractions } from './services/projectChatExtractor.js'
import * as projects from './services/projectService.js'
import * as departments from './services/departmentService.js'
import * as tasks from './services/taskService.js'
import * as gates from './services/gateService.js'
import * as impact from './services/impactService.js'
import * as orchestrator from './services/orchestratorService.js'
import * as stageSettings from './services/stageSettingsService.js'
import * as validation from './services/validationService.js'
import * as taskRunner from './services/taskRunnerService.js'
import { ENGINE_MODELS, fetchCursorModels, readTranscript, spawnCliChatStream } from './services/cliEngineService.js'
import { getBuildEngine, setBuildEngine } from './services/stageSettingsService.js'
import { getQaBugRouting, setQaBugRouting } from './services/qaBugRoutingService.js'
import { resetTask } from './services/taskResetService.js'
import * as github from './services/githubService.js'
import * as importService from './services/importService.js'
import * as manualWork from './services/manualWorkService.js'
import * as costs from './services/costService.js'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'


const execAsync = promisify(execChild)

// ─── Database ────────────────────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const DB_PATH = join(__dirname, 'data', 'project-studio.db')
const MIGRATIONS_DIR = join(__dirname, 'db', 'migrations')
const db = initDb(DB_PATH, MIGRATIONS_DIR)


// Recover orphaned pipeline runs from before restart
taskRunner.recoverRunningPipelines().catch(err => console.error("[TaskRunner] Recovery failed:", err.message))
// Clean shutdown
process.on('SIGTERM', () => { closeDb(); process.exit(0) })
process.on('SIGINT', () => { closeDb(); process.exit(0) })

// ─── Memory helpers ──────────────────────────────────────────────────────────

const WORKSPACE = process.env.OPENCLAW_WORKSPACE || join(homedir(), '.openclaw', 'workspace')
// Use bun directly to run the qmd script — avoids PATH issues in systemd services
// where bun isn't on the restricted PATH the service runs with.
const BUN_BIN = process.env.BUN_BIN || join(homedir(), '.bun', 'bin', 'bun')
const QMD_SCRIPT = process.env.QMD_SCRIPT || join(homedir(), '.bun', 'install', 'global', 'node_modules', '@tobilu', 'qmd', 'dist', 'cli', 'qmd.js')
const QMD_BIN = process.env.QMD_BIN || null // kept for override; we use BUN_BIN + QMD_SCRIPT below

function qmdCmd(args) {
  // If QMD_BIN override set, use it directly; otherwise invoke bun <script>
  if (QMD_BIN) return `${QMD_BIN} ${args}`
  return `${BUN_BIN} ${QMD_SCRIPT} ${args}`
}

// Allowed readable paths (workspace-relative) — anything under workspace is fair game
function resolveWorkspacePath(relPath) {
  const base = resolve(WORKSPACE)
  // Reject absolute paths before joining — path.join(base, '/etc/passwd') would silently produce base/etc/passwd
  if (relPath.startsWith('/')) throw new Error('Path outside workspace')
  const target = resolve(join(base, relPath))
  if (!target.startsWith(base + '/') && target !== base) {
    throw new Error('Path outside workspace')
  }
  return target
}

// Parse qmd status output into structured object
function parseQmdStatus(raw) {
  const result = {
    indexPath: null, indexSizeKb: null,
    totalDocs: null, totalVectors: null, lastUpdated: null,
    collections: [], gpu: null, cpuCores: null,
  }
  const lines = raw.split('\n')
  for (const line of lines) {
    const l = line.trim()
    if (l.startsWith('Index:')) result.indexPath = l.replace('Index:', '').trim()
    if (l.startsWith('Size:')) result.indexSizeKb = l.replace('Size:', '').trim()
    if (l.startsWith('Total:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalDocs = parseInt(m[1], 10)
    }
    if (l.startsWith('Vectors:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalVectors = parseInt(m[1], 10)
    }
    if (l.startsWith('Updated:')) result.lastUpdated = l.replace('Updated:', '').trim()
    if (l.startsWith('GPU:')) result.gpu = l.replace('GPU:', '').trim()
    if (l.startsWith('CPU:')) result.cpuCores = l.replace('CPU:', '').trim()
  }
  // Parse collections
  const collMatch = raw.match(/Collections\n([\s\S]*?)\n(?:Examples|Models|Device|$)/m)
  if (collMatch) {
    const collLines = collMatch[1].split('\n').filter(l => l.includes('qmd://'))
    for (const cl of collLines) {
      const m = cl.match(/qmd:\/\/([^/]+)/)
      if (m) result.collections.push(m[1])
    }
  }
  return result
}

// Parse qmd search output into result array
function parseQmdSearch(raw) {
  const results = []
  const blocks = raw.split(/\n(?=qmd:\/\/)/)
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (!lines[0]) continue
    const pathLine = lines[0].trim()
    const pathMatch = pathLine.match(/^(qmd:\/\/[^\s]+)/)
    if (!pathMatch) continue
    const uri = pathMatch[1]
    const scoreLine = lines.find(l => l.includes('Score:'))
    const score = scoreLine ? scoreLine.replace('Score:', '').trim() : null
    // Everything after the @@ line is snippet
    const atIdx = lines.findIndex(l => l.startsWith('@@'))
    const snippet = atIdx >= 0
      ? lines.slice(atIdx + 1).join('\n').trim()
      : lines.slice(1).filter(l => !l.includes('Score:')).join('\n').trim()
    results.push({ uri, score, snippet: snippet.slice(0, 500) })
  }
  return results
}

// List memory files in workspace with mtime
async function listMemoryFiles() {
  const QUICK_ACCESS = [
    'MEMORY.md',
    'context/projects.md',
    'context/biz.md',
    'context/ideas.md',
    'context/current-focus.md',
  ]
  const results = []
  for (const rel of QUICK_ACCESS) {
    try {
      const abs = resolveWorkspacePath(rel)
      const s = await stat(abs)
      results.push({ path: rel, mtime: s.mtime.toISOString(), size: s.size })
    } catch {
      results.push({ path: rel, mtime: null, size: null })
    }
  }
  // Daily logs: scan memory/ dir
  try {
    const { stdout } = await execAsync(
      `ls ${join(WORKSPACE, 'memory')}/*.md 2>/dev/null | sort -r | head -30`,
      { timeout: 3000 }
    )
    const logFiles = stdout.trim().split('\n').filter(Boolean)
    for (const abs of logFiles) {
      const rel = abs.replace(WORKSPACE + '/', '')
      if (QUICK_ACCESS.includes(rel)) continue
      try {
        const s = await stat(abs)
        results.push({ path: rel, mtime: s.mtime.toISOString(), size: s.size })
      } catch {
        results.push({ path: rel, mtime: null, size: null })
      }
    }
  } catch {}
  return results
}
// ─────────────────────────────────────────────────────────────────────────────

const PORT = 9091
const SCOPE_LIST = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']

// Send connect to gateway with device identity. Nonce must be the gateway's challenge nonce (no placeholder).
function sendConnect(ws, token, nonce) {
  const params = {
    minProtocol: 3,
    maxProtocol: 3,
    client: { id: 'openclaw-control-ui', version: 'v1.0.0', platform: 'node', mode: 'webchat' },
    role: 'operator',
    scopes: SCOPE_LIST,
    auth: { token },
    caps: ['tool-events'],
  }
  const device = signChallenge(nonce, token, 'openclaw-control-ui', 'webchat', 'operator', SCOPE_LIST)
  if (device) params.device = device
  const id = `mc-connect-${Date.now()}`
  ws.connectId = id
  ws.send(JSON.stringify({ type: 'req', id, method: 'connect', params }))
}



// Run a systemctl --user command safely; returns { ok, output, error }
async function systemctlUser(action, service) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return { ok: false, error: 'Invalid service name' }
  const allowed = ['start', 'stop', 'restart', 'status']
  if (!allowed.includes(action)) return { ok: false, error: 'Invalid action' }
  try {
    const { stdout, stderr } = await execAsync(
      `systemctl --user ${action} ${service} --no-pager`,
      { timeout: 8000 }
    )
    return { ok: true, output: stdout || stderr }
  } catch (err) {
    // systemctl status exits non-zero when stopped — still useful output
    if (action === 'status') return { ok: true, output: err.stdout || err.stderr || err.message }
    return { ok: false, error: err.message }
  }
}

// Get service running state from systemctl status output
function parseServiceState(output) {
  if (!output) return 'unknown'
  if (/Active: active \(running\)/.test(output)) return 'running'
  if (/Active: inactive/.test(output)) return 'stopped'
  if (/Active: failed/.test(output)) return 'failed'
  if (/could not be found/.test(output) || /not.*found/.test(output)) return 'not-installed'
  return 'unknown'
}


// Check if a systemd user service is enabled (auto-start on boot)
async function isServiceEnabled(service) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return false
  try {
    const { stdout } = await execAsync(
      `systemctl --user is-enabled ${service} 2>/dev/null`,
      { timeout: 5000 }
    )
    return stdout.trim() === 'enabled'
  } catch {
    return false
  }
}

// Enable or disable a systemd user service (auto-start toggle)
async function setServiceAutoStart(service, enabled) {
  if (!/^[a-zA-Z0-9@._-]+$/.test(service)) return { ok: false, error: 'Invalid service name' }
  const action = enabled ? 'enable' : 'disable'
  try {
    await execAsync(
      `systemctl --user ${action} ${service} --no-pager`,
      { timeout: 8000 }
    )
    return { ok: true, enabled: await isServiceEnabled(service) }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}
// Get last N lines of journald logs for a service
async function getServiceLogs(service, lines = 30) {
  try {
    const { stdout } = await execAsync(
      `journalctl --user -u ${service} -n ${lines} --no-pager --output=short-iso`,
      { timeout: 5000 }
    )
    return stdout.trim()
  } catch (err) {
    return err.stdout?.trim() || err.message || 'No logs available'
  }
}

// Get git status for a project by its location path
async function getGitStatus(locationPath, repo) {
  try {
    const dir = locationPath.replace(/^~/, process.env.HOME || '')
    const [branchRes, logRes, statusRes, behindRes, prRes] = await Promise.all([
      execAsync('git rev-parse --abbrev-ref HEAD', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git log -1 --format="%h|||%s|||%ar" 2>/dev/null', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git status --short 2>/dev/null', { cwd: dir, timeout: 3000 }).catch(() => null),
      execAsync('git fetch --quiet 2>/dev/null; echo "$(git rev-list --count HEAD..origin/main 2>/dev/null || echo 0)|||$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)"', { cwd: dir, timeout: 6000 }).catch(() => null),
      repo
        ? execAsync(`gh pr list --repo ${repo} --state open --json number,title,url --limit 5 2>/dev/null`, { cwd: dir, timeout: 5000 }).catch(() => null)
        : Promise.resolve(null),
    ])
    const branch = branchRes?.stdout?.trim() || null
    const logParts = logRes?.stdout?.trim().split('|||') || []
    const lastCommitHash = logParts[0] || null
    const lastCommitMessage = logParts[1] || null
    const lastCommitAge = logParts[2] || null
    const uncommitted = (statusRes?.stdout?.trim() || '').split('\n').filter(Boolean).length
    const behindParts = (behindRes?.stdout?.trim() || '0|||0').split('|||')
    const behindBy = parseInt(behindParts[0] || '0', 10) || 0
    const aheadBy = parseInt(behindParts[1] || '0', 10) || 0
    let openPRs = []
    if (prRes?.stdout) {
      try { openPRs = JSON.parse(prRes.stdout.trim()) } catch {}
    }
    return { branch, lastCommitHash, lastCommitMessage, lastCommitAge, uncommitted, behindBy, aheadBy, openPRs, error: null }
  } catch (err) {
    return { branch: null, lastCommitHash: null, lastCommitMessage: null, lastCommitAge: null, uncommitted: 0, behindBy: 0, aheadBy: 0, openPRs: [], error: err.message }
  }
}

// Collect JSON body for API requests
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const buf = Buffer.concat(chunks).toString('utf-8')
      if (!buf.trim()) return resolve({})
      try {
        resolve(JSON.parse(buf))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

function sendCors(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(JSON.stringify(data))
}

// Use noServer so we own all HTTP; only hand upgrade to ws for /gateway-ws (avoids ws swallowing /api requests)
const wss = new WebSocketServer({ noServer: true })

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || ''
  // req.url can be path-only (/api/prompts) or absolute (http://127.0.0.1:9091/api/prompts); normalize to path
  const url = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
    ? new URL(rawUrl).pathname
    : rawUrl.split('?')[0]
  const method = req.method || 'GET'

  // CORS preflight
  if (method === 'OPTIONS' && url.startsWith('/api/')) {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    })
    res.end()
    return
  }

  // API routes — handle first so they never fall through
  if (url.startsWith('/api/')) {
    // slice(5) = after "/api/"; slice(4) would leave a leading slash so "app-state" never matches
    const apiPath = (url.slice(5).replace(/\?.*$/, '').replace(/\/$/, '') || '').trim()
    const pathParts = apiPath.split('/').filter(Boolean)

    try {
      if (apiPath === 'health' && method === 'GET') {
        return sendCors(res, 200, { ok: true })
      }

      // ── PS Logs: tail mission-control-dev service logs ──────────────────
      if (apiPath === 'ps-logs' && method === 'GET') {
        const rawQs = (req.url || '').split('?')[1] || ''
        const qs = Object.fromEntries(new URLSearchParams(rawQs))
        const lines = Math.min(parseInt(qs.lines) || 200, 1000)
        const since = qs.since || '1h ago'
        try {
          const { stdout } = await execAsync(
            `journalctl --user -u mission-control-dev --no-pager -n ${lines} --since "${since}" -o short-monotonic 2>&1`
          )
          // Strip journalctl prefix + concurrently [0]/[1] tag for clean output
          const cleaned = stdout.replace(/^\s*\[[\d.]+\]\s+\S+\s+\S+:\s*(?:\[[01]\]\s*)?/gm, '')
          return sendCors(res, 200, { logs: cleaned })
        } catch (err) {
          return sendCors(res, 200, { logs: err.stdout || err.message || 'Failed to read logs' })
        }
      }

      // ── Chat drafts: get ──────────────────────────────────────────────────
      if (pathParts[0] === 'chat-draft' && pathParts.length === 2 && method === 'GET') {
        const row = db.prepare('SELECT draft_text FROM chat_drafts WHERE context_key = ?').get(pathParts[1])
        return sendCors(res, 200, { draft: row?.draft_text || '' })
      }

      // ── Chat drafts: save ─────────────────────────────────────────────────
      if (pathParts[0] === 'chat-draft' && pathParts.length === 2 && method === 'PUT') {
        const body = await readBody(req)
        const draft = typeof body.draft === 'string' ? body.draft : ''
        if (draft) {
          db.prepare("INSERT INTO chat_drafts (context_key, draft_text, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(context_key) DO UPDATE SET draft_text = ?, updated_at = datetime('now')")
            .run(pathParts[1], draft, draft)
        } else {
          db.prepare('DELETE FROM chat_drafts WHERE context_key = ?').run(pathParts[1])
        }
        return sendCors(res, 200, { ok: true })
      }
      if (apiPath === 'models' && method === 'GET') {
        try {
          const configPath = join(homedir(), '.openclaw', 'openclaw.json')
          const config = JSON.parse(readFileSync_(configPath, 'utf8'))
          const providers = config?.models?.providers || {}
          const models = []
          for (const [provName, prov] of Object.entries(providers)) {
            for (const m of (prov.models || [])) {
              models.push({ id: `${provName}/${m.id}`, name: m.name || m.id, provider: provName })
            }
          }
          return sendCors(res, 200, { models })
        } catch (err) {
          return sendCors(res, 200, { models: [] })
        }
      }
      if (apiPath === 'prompts' && method === 'GET') {
        const list = data.getPrompts()
        return sendCors(res, 200, { prompts: list })
      }
      if (pathParts[0] === 'prompts' && pathParts.length === 2 && method === 'PATCH') {
        const id = decodeURIComponent(pathParts[1])
        const body = await readBody(req)
        const result = data.updatePrompt(id, body)
        if (!result.ok) return sendCors(res, 400, { error: result.error })
        return sendCors(res, 200, result.prompt)
      }
      if (apiPath === 'prompts' && method === 'POST') {
        const body = await readBody(req)
        const result = data.addPrompt(body)
        return sendCors(res, 201, result.prompt)
      }
      if (pathParts[0] === 'prompts' && pathParts.length === 2 && method === 'DELETE') {
        const id = decodeURIComponent(pathParts[1])
        const result = data.deletePrompt(id)
        if (!result.ok) return sendCors(res, 400, { error: result.error })
        return sendCors(res, 200, {})
      }
      if (apiPath === 'app-state' && method === 'GET') {
        const state = data.getAppState()
        return sendCors(res, 200, state)
      }
      if (apiPath === 'app-state' && method === 'PUT') {
        const body = await readBody(req)
        const state = data.putAppState(body)
        return sendCors(res, 200, state)
      }
      // ── DevOps: list all projects with live status ─────────────────────────
      if (apiPath === 'devops/projects' && method === 'GET') {
        const dbProjects = projects.listDevOpsProjects()
        const results = await Promise.all(
          dbProjects.map(async (p) => {
            // Only query systemd + git for projects that have a service or path
            const [serviceStatus, git, autoStart] = await Promise.all([
              p.service_name
                ? systemctlUser('status', p.service_name)
                : Promise.resolve({ output: '' }),
              p.path
                ? getGitStatus(p.path, p.github_repo)
                : Promise.resolve({ branch: null, lastCommitHash: null, lastCommitMessage: null, lastCommitAge: null, uncommitted: 0, behindBy: 0, aheadBy: 0, openPRs: [], error: null }),
              p.service_name
                ? isServiceEnabled(p.service_name)
                : Promise.resolve(false),
            ])
            const state = p.service_name ? parseServiceState(serviceStatus.output) : 'none'
            return { ...p, state, git, autoStart }
          })
        )
        return sendCors(res, 200, { projects: results })
      }
      // ── DevOps: service action (start/stop/restart) ────────────────────────
      if (pathParts[0] === 'devops' && pathParts[1] === 'projects' && pathParts.length === 4 && pathParts[3] === 'action' && method === 'POST') {
        const project = projects.getDevOpsProject(decodeURIComponent(pathParts[2]))
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        if (!project.service_name) return sendCors(res, 400, { error: 'Project has no service configured' })
        const body = await readBody(req)
        const action = body.action
        if (!['start', 'stop', 'restart'].includes(action)) return sendCors(res, 400, { error: 'Invalid action' })
        const result = await systemctlUser(action, project.service_name)
        if (!result.ok) return sendCors(res, 500, { error: result.error })
        const { output: statusOutput } = await systemctlUser('status', project.service_name)
        const state = parseServiceState(statusOutput)
        return sendCors(res, 200, { ok: true, state })
      }
      // ── DevOps: service logs ───────────────────────────────────────────────
      if (pathParts[0] === 'devops' && pathParts[1] === 'projects' && pathParts.length === 4 && pathParts[3] === 'logs' && method === 'GET') {
        const project = projects.getDevOpsProject(decodeURIComponent(pathParts[2]))
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        if (!project.service_name) return sendCors(res, 200, { logs: 'No service configured for this project' })
        const logs = await getServiceLogs(project.service_name)
        return sendCors(res, 200, { logs })
      }
      // ── DevOps: toggle auto-start ──────────────────────────────────────────
      if (pathParts[0] === 'devops' && pathParts[1] === 'projects' && pathParts.length === 4 && pathParts[3] === 'auto-start' && method === 'POST') {
        const project = projects.getDevOpsProject(decodeURIComponent(pathParts[2]))
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        if (!project.service_name) return sendCors(res, 400, { error: 'Project has no service configured' })
        const body = await readBody(req)
        if (typeof body.enabled !== 'boolean') return sendCors(res, 400, { error: 'enabled (boolean) required' })
        const result = await setServiceAutoStart(project.service_name, body.enabled)
        if (!result.ok) return sendCors(res, 500, { error: result.error })
        return sendCors(res, 200, { ok: true, autoStart: result.enabled })
      }
      // ── Memory: status ────────────────────────────────────────────────────
      if (apiPath === 'memory/status' && method === 'GET') {
        try {
          const { stdout } = await execAsync(qmdCmd("status 2>/dev/null"), { timeout: 8000 })
          const parsed = parseQmdStatus(stdout)
          return sendCors(res, 200, { ok: true, ...parsed, raw: stdout })
        } catch (err) {
          return sendCors(res, 200, { ok: false, error: err.message })
        }
      }

      // ── Memory: search ────────────────────────────────────────────────────
      if (apiPath === 'memory/search' && method === 'GET') {
        const qs = new URL(rawUrl, 'http://localhost').searchParams
        const q = qs.get('q') || ''
        if (!q.trim()) return sendCors(res, 400, { error: 'Missing q param' })
        try {
          const { stdout } = await execAsync(
            qmdCmd(`search ${JSON.stringify(q)} -c workspace 2>/dev/null`),
            { timeout: 10000 }
          )
          const results = parseQmdSearch(stdout)
          return sendCors(res, 200, { ok: true, results, query: q })
        } catch (err) {
          return sendCors(res, 200, { ok: false, results: [], error: err.message })
        }
      }

      // ── Memory: list files ────────────────────────────────────────────────
      if (apiPath === 'memory/files' && method === 'GET') {
        const files = await listMemoryFiles()
        return sendCors(res, 200, { ok: true, files })
      }

      // ── Memory: read file ─────────────────────────────────────────────────
      if (pathParts[0] === 'memory' && pathParts[1] === 'file' && method === 'GET') {
        const qs = new URL(rawUrl, 'http://localhost').searchParams
        const relPath = qs.get('path') || ''
        if (!relPath) return sendCors(res, 400, { error: 'Missing path param' })
        try {
          const abs = resolveWorkspacePath(relPath)
          const content = await readFile(abs, 'utf-8')
          const s = await stat(abs)
          return sendCors(res, 200, { ok: true, path: relPath, content, mtime: s.mtime.toISOString() })
        } catch (err) {
          if (err.message === 'Path outside workspace') return sendCors(res, 403, { error: 'Forbidden' })
          if (err.code === 'ENOENT') return sendCors(res, 404, { error: 'File not found' })
          return sendCors(res, 500, { error: err.message })
        }
      }

      // ── Memory: write file ────────────────────────────────────────────────
      if (pathParts[0] === 'memory' && pathParts[1] === 'file' && method === 'PUT') {
        const qs = new URL(rawUrl, 'http://localhost').searchParams
        const relPath = qs.get('path') || ''
        if (!relPath) return sendCors(res, 400, { error: 'Missing path param' })
        // Only allow writing known safe paths
        const WRITABLE = ['MEMORY.md', 'context/projects.md', 'context/biz.md', 'context/ideas.md', 'context/current-focus.md']
        const isWritable = WRITABLE.includes(relPath) || relPath.startsWith('memory/')
        if (!isWritable) return sendCors(res, 403, { error: 'File not writable via UI' })
        try {
          const abs = resolveWorkspacePath(relPath)
          const body = await readBody(req)
          if (typeof body.content !== 'string') return sendCors(res, 400, { error: 'Missing content' })
          await writeFile(abs, body.content, 'utf-8')
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          if (err.message === 'Path outside workspace') return sendCors(res, 403, { error: 'Forbidden' })
          return sendCors(res, 500, { error: err.message })
        }
      }

      // ── Memory: reindex ───────────────────────────────────────────────────
      if (apiPath === 'memory/reindex' && method === 'POST') {
        try {
          await execAsync(qmdCmd("update 2>/dev/null"), { timeout: 30000 })
          await execAsync(qmdCmd("embed 2>/dev/null"), { timeout: 60000 })
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          return sendCors(res, 500, { error: err.message })
        }
      }


      // ── Ideas Lab: list ideas ─────────────────────────────────────────────
      if (apiPath === 'ideas' && method === 'GET') {
        return sendCors(res, 200, { ideas: ideas.listIdeas() })
      }
      // ── Ideas Lab: create idea ────────────────────────────────────────────
      if (apiPath === 'ideas' && method === 'POST') {
        const body = await readBody(req)
        if (!body.name?.trim()) return sendCors(res, 400, { error: 'name is required' })
        const idea = ideas.createIdea(body.name.trim())
        return sendCors(res, 201, { idea })
      }
      // ── Ideas Lab: get idea ───────────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts.length === 2 && method === 'GET') {
        const idea = ideas.getIdea(pathParts[1])
        if (!idea) return sendCors(res, 404, { error: 'Idea not found' })
        const messages = ideas.getMessages(idea.id)
        const canvas = ideas.getCanvasState(idea.id)
        const brief = ideas.getLatestBrief(idea.id)
        return sendCors(res, 200, { idea, messages, canvas, brief })
      }
      // ── Ideas Lab: update idea ────────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts.length === 2 && method === 'PATCH') {
        const body = await readBody(req)
        const idea = ideas.updateIdea(pathParts[1], body)
        if (!idea) return sendCors(res, 404, { error: 'Idea not found' })
        return sendCors(res, 200, { idea })
      }
      // ── Ideas Lab: delete (archive) idea ──────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts.length === 2 && method === 'DELETE') {
        ideas.deleteIdea(pathParts[1])
        return sendCors(res, 200, { ok: true })
      }
      // ── Ideas Lab: duplicate idea ─────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'duplicate' && pathParts.length === 3 && method === 'POST') {
        const newIdea = ideas.duplicateIdea(pathParts[1])
        return sendCors(res, 201, { idea: newIdea })
      }
      // ── Ideas Lab: get messages ───────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'messages' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, { messages: ideas.getMessages(pathParts[1]) })
      }
      // ── Ideas Lab: add message ────────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'messages' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.content?.trim()) return sendCors(res, 400, { error: 'content is required' })
        const role = body.role || 'user'
        if (!['user', 'assistant'].includes(role)) return sendCors(res, 400, { error: 'role must be user or assistant' })
        const msg = ideas.addMessage(pathParts[1], role, body.content.trim(), body.meta || null)
        return sendCors(res, 200, { message: msg })
      }
      // ── Ideas Lab: get canvas state ───────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'canvas' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, { canvas: ideas.getCanvasState(pathParts[1]) })
      }
      // ── Ideas Lab: add canvas item ────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'canvas' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.section || !body.content?.trim()) return sendCors(res, 400, { error: 'section and content are required' })
        try {
          const item = ideas.addCanvasItem(pathParts[1], {
            section: body.section,
            content: body.content.trim(),
            priority: body.priority,
            severity: body.severity,
            blocking: body.blocking,
            rationale: body.rationale,
            sourceMessageId: body.sourceMessageId,
          })
          return sendCors(res, 201, { item })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Ideas Lab: update canvas item ─────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'canvas' && pathParts.length === 4 && method === 'PATCH') {
        const body = await readBody(req)
        const item = ideas.updateCanvasItem(pathParts[3], body)
        if (!item) return sendCors(res, 404, { error: 'Canvas item not found' })
        return sendCors(res, 200, { item })
      }
      // ── Ideas Lab: delete canvas item ─────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'canvas' && pathParts.length === 4 && method === 'DELETE') {
        ideas.deleteCanvasItem(pathParts[3])
        return sendCors(res, 200, { ok: true })
      }
      // ── Ideas Lab: canvas state for prompt ────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'prompt-state' && pathParts.length === 3 && method === 'GET') {
        const idea = ideas.getIdea(pathParts[1])
        if (!idea) return sendCors(res, 404, { error: 'Idea not found' })
        const canvasText = ideas.buildCanvasStateForPrompt(pathParts[1])
        const systemPrompt = buildIdeasLabSystemPrompt(canvasText, idea.name)
        return sendCors(res, 200, { systemPrompt, canvasText })
      }
      // ── Ideas Lab: parse extractions from assistant response ──────────────
      if (apiPath === 'ideas/parse-extractions' && method === 'POST') {
        const body = await readBody(req)
        if (!body.content) return sendCors(res, 400, { error: 'content is required' })
        const result = parseCanvasExtractions(body.content, body.sourceMessageId || null)
        return sendCors(res, 200, result)
      }
      // ── Ideas Lab: generate brief ─────────────────────────────────────────
      if (pathParts[0] === 'ideas' && pathParts[2] === 'brief' && pathParts.length === 3 && method === 'POST') {
        try {
          const brief = ideas.generateBrief(pathParts[1])
          return sendCors(res, 201, { brief })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Ideas Lab: get brief ──────────────────────────────────────────────
      if (pathParts[0] === 'briefs' && pathParts.length === 2 && method === 'GET') {
        const brief = ideas.getBrief(pathParts[1])
        if (!brief) return sendCors(res, 404, { error: 'Brief not found' })
        return sendCors(res, 200, { brief })
      }
      // ── Ideas Lab: retract brief ──────────────────────────────────────────
      if (pathParts[0] === 'briefs' && pathParts[2] === 'retract' && pathParts.length === 3 && method === 'POST') {
        try {
          const result = ideas.retractBrief(pathParts[1])
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Ideas Lab: approve brief ──────────────────────────────────────────
      if (pathParts[0] === 'briefs' && pathParts[2] === 'approve' && pathParts.length === 3 && method === 'POST') {
        const result = ideas.approveBrief(pathParts[1])
        if (!result) return sendCors(res, 404, { error: 'Brief not found' })
        // Git init the new project directory (async, non-blocking)
        if (result.projectId) {
          projects.gitInit(result.projectId).catch(err => console.error('[Brief Approve] Git init failed:', err.message))
        }
        return sendCors(res, 200, { brief: result.brief, projectId: result.projectId })
      }
      // ── Project Chat: get messages + canvas state ─────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts.length === 2 && method === 'GET') {
        try {
          const sessionId = new URL(req.url, 'http://localhost').searchParams.get('sessionId')
          const data = projectChat.getProjectChatData(pathParts[1], sessionId)
          return sendCors(res, 200, data)
        } catch (err) {
          return sendCors(res, 404, { error: err.message })
        }
      }
      // ── Project Chat: store a message ──────────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'messages' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.content?.trim()) return sendCors(res, 400, { error: 'content is required' })
        const role = body.role || 'user'
        if (!['user', 'assistant'].includes(role)) return sendCors(res, 400, { error: 'role must be user or assistant' })
        const msg = projectChat.addMessage(pathParts[1], role, body.content.trim(), body.meta || null, body.sessionId || null)
        return sendCors(res, 200, { message: msg })
      }
      // ── Project Chat Sessions: list sessions ──────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sessions' && pathParts.length === 3 && method === 'GET') {
        const sessions = projectChat.listSessions(pathParts[1])
        return sendCors(res, 200, { sessions })
      }
      // ── Project Chat Sessions: create session ─────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sessions' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const session = projectChat.createSession(pathParts[1], {
          title: body.title || null,
          modelUsed: body.modelUsed || null,
        })
        return sendCors(res, 200, { session })
      }
      // ── Project Chat Sessions: update session (archive, set summary, rename) ─
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sessions' && pathParts.length === 4 && method === 'PATCH') {
        const body = await readBody(req)
        try {
          const session = projectChat.updateSession(pathParts[3], body)
          return sendCors(res, 200, { session })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Project Chat Sessions: delete session + its messages permanently ──
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sessions' && pathParts.length === 4 && method === 'DELETE') {
        try {
          projectChat.deleteSession(pathParts[3])
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Project Chat Sessions: get session history (read-only transcript) ──
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sessions' && pathParts[3] && pathParts[4] === 'messages' && pathParts.length === 5 && method === 'GET') {
        const messages = projectChat.getSessionHistory(pathParts[1], pathParts[3])
        const session = projectChat.getSession(pathParts[3])
        return sendCors(res, 200, { messages, session })
      }
      // ── Project Chat Sessions: ensure active session ──────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'ensure-session' && pathParts.length === 3 && method === 'POST') {
        const session = projectChat.ensureActiveSession(pathParts[1])
        return sendCors(res, 200, { session })
      }
      // ── Project Chat: clear needs_assessment flag ─────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'clear-assessment' && pathParts.length === 3 && method === 'POST') {
        projectChat.clearNeedsAssessment(pathParts[1])
        return sendCors(res, 200, { ok: true })
      }
      // ── Project Chat: get prompt state ─────────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'prompt-state' && pathParts.length === 3 && method === 'GET') {
        try {
          const state = projectChat.getPromptState(pathParts[1])
          return sendCors(res, 200, state)
        } catch (err) {
          return sendCors(res, 404, { error: err.message })
        }
      }
      // ── Project Chat: parse extractions from assistant response ─────────────
      if (apiPath === 'project-chat/parse-extractions' && method === 'POST') {
        const body = await readBody(req)
        if (!body.content) return sendCors(res, 400, { error: 'content is required' })
        const result = parseProjectChatExtractions(body.content, body.sourceMessageId || null)
        return sendCors(res, 200, result)
      }
      // ── Project Chat: add canvas item ──────────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'canvas' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.section || !body.content?.trim()) return sendCors(res, 400, { error: 'section and content are required' })
        try {
          const item = projectChat.addCanvasItem(pathParts[1], {
            section: body.section,
            content: body.content.trim(),
            sourceMessageId: body.sourceMessageId,
          })
          return sendCors(res, 201, { item })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Project Chat: update canvas item ───────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'canvas' && pathParts.length === 4 && method === 'PATCH') {
        const body = await readBody(req)
        const item = projectChat.updateCanvasItem(pathParts[3], body)
        if (!item) return sendCors(res, 404, { error: 'Canvas item not found' })
        return sendCors(res, 200, { item })
      }
      // ── Project Chat: delete canvas item ───────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'canvas' && pathParts.length === 4 && method === 'DELETE') {
        projectChat.deleteCanvasItem(pathParts[3])
        return sendCors(res, 200, { ok: true })
      }
      // ── Project Chat: apply selected canvas items ──────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'apply' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!Array.isArray(body.itemIds) || body.itemIds.length === 0) {
          return sendCors(res, 400, { error: 'itemIds array is required' })
        }
        try {
          const result = projectChat.applyCanvasItems(pathParts[1], body.itemIds)
          return sendCors(res, 200, { result })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Project Chat: get all brief versions for a project ──────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'briefs' && pathParts.length === 3 && method === 'GET') {
        try {
          const briefs = projectChat.getBriefVersions(pathParts[1])
          return sendCors(res, 200, { briefs })
        } catch (err) {
          return sendCors(res, 500, { error: err.message })
        }
      }
      // ── Project Chat: create a brief version manually ─────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'briefs' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.contentJson) return sendCors(res, 400, { error: 'contentJson is required' })
        try {
          const brief = projectChat.createBriefVersion(pathParts[1], {
            contentJson: body.contentJson,
            changesFromPrevious: body.changesFromPrevious || null,
          })
          return sendCors(res, 200, { brief })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Project Chat: run code analysis ───────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'analyse' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        if (!body.query?.trim()) return sendCors(res, 400, { error: 'query is required' })
        try {
          const result = await projectChat.analyseProject(pathParts[1], {
            query: body.query,
            scope: body.scope || null,
          })
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Project Chat: get/set chat model ──────────────────────────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'chat-model' && pathParts.length === 3 && method === 'GET') {
        const row = db.prepare('SELECT chat_model, default_model FROM projects WHERE id = ?').get(pathParts[1])
        return sendCors(res, 200, {
          chat_model: row?.chat_model || null,
          default_model: row?.default_model || null,
        })
      }
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'chat-model' && pathParts.length === 3 && method === 'PUT') {
        const body = await readBody(req)
        db.prepare("UPDATE projects SET chat_model = ?, updated_at = datetime('now') WHERE id = ?")
          .run(body.chat_model || null, pathParts[1])
        return sendCors(res, 200, { chat_model: body.chat_model || null })
      }

      // ── Project Chat: sync project context (manual refresh button) ────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'sync-context' && pathParts.length === 3 && method === 'GET') {
        try {
          const context = projectChat.getProjectContextRefresh(pathParts[1])
          return sendCors(res, 200, { context })
        } catch (err) {
          return sendCors(res, 404, { error: err.message })
        }
      }

      // ── Project Chat: post-apply context (auto-sync after canvas apply) ───
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'post-apply-context' && pathParts.length === 3 && method === 'GET') {
        try {
          const context = projectChat.getPostApplyContext(pathParts[1])
          return sendCors(res, 200, { context })
        } catch (err) {
          return sendCors(res, 404, { error: err.message })
        }
      }

      // ── Project Chat: SSE stream — send message via Claude CLI ────────────
      if (pathParts[0] === 'project-chat' && pathParts[2] === 'stream' && pathParts.length === 3 && method === 'POST') {
        const projectId = pathParts[1]
        const body = await readBody(req)
        if (!body.message?.trim()) return sendCors(res, 400, { error: 'message is required' })

        const project = projects.getProject(projectId)
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        if (!project.path) return sendCors(res, 400, { error: 'No codebase path set for this project.' })

        // Expand ~ to real home directory (Node spawn doesn't expand shell tildes)
        const resolvedProjectPath = project.path.replace(/^~/, homedir())

        // Resolve session and CLI session ID for --resume
        const sessionId = body.sessionId || null
        let cliSessionId = null
        if (sessionId) {
          const session = projectChat.getSession(sessionId)
          if (session) cliSessionId = session.cli_session_id || null
        }

        // Resolve effective model
        const chatModel = body.model || project.chat_model || project.default_model || null

        // Response mode: 'streaming' (default) or 'structured'
        const responseMode = body.responseMode === 'structured' ? 'structured' : 'streaming'

        // Build system prompt for first turn (when no CLI session to resume)
        let systemPromptContent = null
        if (!cliSessionId) {
          const { systemPrompt } = projectChat.getPromptState(projectId)
          systemPromptContent = systemPrompt
          console.log(`[ProjectChat] System prompt built: ${systemPromptContent.length} chars`)
        } else {
          console.log(`[ProjectChat] Resuming CLI session: ${cliSessionId} — skipping system prompt`)
        }

        // Load JSON schema as inline string for structured mode
        let jsonSchemaStr = null
        if (responseMode === 'structured') {
          try {
            jsonSchemaStr = readFileSync_(join(__dirname, 'services', 'projectChatSchema.json'), 'utf8')
          } catch (err) {
            console.error('[ProjectChat] Failed to read schema file:', err.message)
          }
        }

        // Build the prompt — may include context refresh prefix
        let fullPrompt = body.message.trim()
        if (body.contextPrefix) {
          fullPrompt = body.contextPrefix + '\n\n' + fullPrompt
        }

        // Store user message in DB
        projectChat.addMessage(projectId, 'user', body.message.trim(), null, sessionId)

        // SSE headers
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        })

        const abortController = new AbortController()
        req.on('close', () => abortController.abort())

        // Stream assistant text chunks as SSE events
        let lastTextChunk = ''
        try {
          const result = await spawnCliChatStream({
            projectPath: resolvedProjectPath,
            prompt: fullPrompt,
            systemPrompt: systemPromptContent,
            jsonSchema: jsonSchemaStr,
            model: chatModel,
            resumeSessionId: cliSessionId,
            responseMode,
            onEvent: (event) => {
              // Only forward events in streaming mode
              if (event.type === 'assistant' && event.message?.content) {
                for (const block of event.message.content) {
                  if (block.type === 'text' && block.text) {
                    lastTextChunk = block.text
                    res.write(`data: ${JSON.stringify({ type: 'text', text: block.text })}\n\n`)
                  } else if (block.type === 'tool_use') {
                    const toolName = block.name || 'tool'
                    const input = typeof block.input === 'object' ? (block.input.command || block.input.file_path || block.input.path || '') : ''
                    res.write(`data: ${JSON.stringify({ type: 'tool', tool: toolName, input: String(input).slice(0, 100) })}\n\n`)
                  }
                }
              }
            },
            timeout: 300_000,
            abortController,
          })

          // No temp file cleanup needed — system prompt passed inline

          // Check for CLI errors before processing result
          if (result.error) {
            console.error('[ProjectChat SSE] CLI error:', result.error)
            res.write(`data: ${JSON.stringify({ type: 'error', message: result.error })}\n\n`)
            res.end()
            return
          }

          // Store CLI session ID for future --resume
          if (result.sessionId && sessionId) {
            try {
              projectChat.updateSession(sessionId, { cli_session_id: result.sessionId })
            } catch { /* non-critical */ }
          }

          // Extract reply and operations from the CLI result
          let reply = ''
          let operations = []

          if (responseMode === 'structured' && result.structuredOutput) {
            // Structured mode: read from structured_output field
            const so = typeof result.structuredOutput === 'string'
              ? JSON.parse(result.structuredOutput)
              : result.structuredOutput
            reply = so.reply || result.result || ''
            operations = so.operations || []
          } else {
            // Streaming mode: parse the result text as JSON (prompt-enforced format)
            try {
              const parsed = typeof result.result === 'object' && result.result !== null
                ? result.result
                : JSON.parse(result.result)
              reply = parsed.reply || (typeof result.result === 'string' ? result.result : '')
              operations = parsed.operations || []
            } catch {
              // Claude didn't return structured JSON — use plain text
              reply = result.result || lastTextChunk || ''
            }
          }

          // Validate operations — reject unknown task IDs
          const { valid, rejected, needsRetry } = projectChat.processCliOperations(projectId, operations)

          // Add valid operations to canvas
          for (const op of valid) {
            try {
              if (op.op === 'add_task') {
                projectChat.addCanvasItem(projectId, {
                  section: 'proposed_tasks',
                  content: JSON.stringify({ title: op.title, description: op.description, stage: op.stage, priority: op.priority, sort_order: op.sort_order }),
                  sourceMessageId: null,
                })
              } else if (op.op === 'remove_task') {
                projectChat.addCanvasItem(projectId, { section: 'removals', content: `${op.task_id}: ${op.reason || 'Removed'}`, sourceMessageId: null })
              } else if (op.op === 'edit_task') {
                const updateDesc = JSON.stringify({ task_id: op.task_id, updates: op.updates })
                projectChat.addCanvasItem(projectId, { section: 'task_changes', content: updateDesc, sourceMessageId: null })
              } else if (op.op === 'reorder') {
                const reorderDesc = JSON.stringify({ task_id: op.task_id, sort_order: op.sort_order })
                projectChat.addCanvasItem(projectId, { section: 'task_changes', content: reorderDesc, sourceMessageId: null })
              } else if (op.op === 'add_decision') {
                projectChat.addCanvasItem(projectId, { section: 'decisions', content: op.content, sourceMessageId: null })
              } else if (op.op === 'add_question') {
                projectChat.addCanvasItem(projectId, { section: 'questions', content: op.content, sourceMessageId: null })
              } else if (op.op === 'brief_change') {
                projectChat.addCanvasItem(projectId, { section: 'brief_changes', content: op.content, sourceMessageId: null })
              }
            } catch (canvasErr) {
              console.error('[ProjectChat SSE] Canvas add failed:', canvasErr.message)
            }
          }

          // Store assistant message in DB
          const meta = {
            usage: result.usage || {},
            cost: result.cost ?? null,
            operations: valid.length > 0 ? valid : undefined,
            rejected: rejected.length > 0 ? rejected : undefined,
          }
          projectChat.addMessage(projectId, 'assistant', reply, meta, sessionId)

          // Send final SSE event with structured data
          res.write(`data: ${JSON.stringify({
            type: 'done',
            reply,
            operations: valid,
            rejected,
            needsRetry,
            usage: result.usage || {},
            cost: result.cost ?? null,
            sessionId: result.sessionId || null,
          })}\n\n`)

        } catch (err) {
          res.write(`data: ${JSON.stringify({ type: 'error', message: err.message || 'Stream failed' })}\n\n`)
        }

        res.end()
        return
      }

      // ── Project Pipeline: dashboard stats ────────────────────────────────
      if (apiPath === 'dashboard/stats' && method === 'GET') {
        const stats = projects.getDashboardStats()
        return sendCors(res, 200, stats)
      }

      // ── Project Pipeline: pending approvals ───────────────────────────────
      if (apiPath === 'dashboard/approvals' && method === 'GET') {
        const approvals = projects.getPendingApprovals()
        return sendCors(res, 200, { approvals })
      }

      // ── Project Pipeline: recent activity ─────────────────────────────────
      if (apiPath === 'dashboard/activity' && method === 'GET') {
        const activity = projects.getRecentActivity(20)
        return sendCors(res, 200, { activity })
      }

      // ── Project Pipeline: list pipeline projects ──────────────────────────
      if (apiPath === 'pipeline/projects' && method === 'GET') {
        const list = projects.listProjects()
        return sendCors(res, 200, { projects: list, stages: projects.PROJECT_STAGES })
      }

      // ── Project Pipeline: get project detail ──────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts.length === 3 && method === 'GET') {
        const detail = projects.getProjectWithDetails(pathParts[2])
        if (!detail) return sendCors(res, 404, { error: 'Project not found' })
        return sendCors(res, 200, { project: detail, stages: projects.PROJECT_STAGES })
      }

      // ── Project Files: file tree ──────────────────────────────────────────
      if (pathParts[0] === "pipeline" && pathParts[1] === "projects" && pathParts[2] && pathParts[3] === "files" && pathParts.length === 4 && method === "GET") {
        const tree = projects.getProjectFileTree(pathParts[2])
        if (!tree) return sendCors(res, 404, { error: "Project directory not found" })
        return sendCors(res, 200, { tree })
      }

      // ── Project Files: file content ───────────────────────────────────────
      if (pathParts[0] === "pipeline" && pathParts[1] === "projects" && pathParts[2] && pathParts[3] === "file-content" && pathParts.length === 4 && method === "GET") {
        const filePath = new URL(rawUrl, "http://localhost").searchParams.get("path")
        if (!filePath) return sendCors(res, 400, { error: "Missing path parameter" })
        const result = projects.getProjectFileContent(pathParts[2], filePath)
        if (!result) return sendCors(res, 404, { error: "File not found" })
        return sendCors(res, 200, result)
      }

      // ── Project Pipeline: create project from brief ───────────────────────
      if (apiPath === 'pipeline/projects' && method === 'POST') {
        const body = await readBody(req)
        if (!body.briefId) return sendCors(res, 400, { error: 'briefId required' })
        try {
          const project = projects.createProjectFromBrief(body.briefId)
          return sendCors(res, 201, { project })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Project Pipeline: update project ──────────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts.length === 3 && method === 'PATCH') {
        const body = await readBody(req)
        const project = projects.updateProject(pathParts[2], body)
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        return sendCors(res, 200, { project })
      }

      // ── Stage Settings: get stage settings for a project ────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'stage-settings' && pathParts.length === 4 && method === 'GET') {
        const settings = stageSettings.getStageSettings(pathParts[2])
        return sendCors(res, 200, { settings })
      }

      // ── Stage Settings: update stage settings for a project ─────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'stage-settings' && pathParts.length === 4 && method === 'PUT') {
        const body = await readBody(req)
        const settings = stageSettings.updateStageSettings(pathParts[2], body.settings || body)
        return sendCors(res, 200, { settings })
      }


      // ── Build Engine: get engine + default model for project ─────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'build-engine' && pathParts.length === 4 && method === 'GET') {
        const result = getBuildEngine(pathParts[2])
        return sendCors(res, 200, { engine: result.build_engine, default_model: result.default_model })
      }

      // ── Build Engine: set engine and/or default model for project ─────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'build-engine' && pathParts.length === 4 && method === 'PUT') {
        const body = await readBody(req)
        if (!body.engine && body.default_model === undefined) return sendCors(res, 400, { error: 'engine or default_model required' })
        try {
          const result = setBuildEngine(pathParts[2], { engine: body.engine, default_model: body.default_model })
          return sendCors(res, 200, { engine: result.build_engine, default_model: result.default_model })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Execution Settings: get timeout + auto-retry for project ─────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'execution-settings' && pathParts.length === 4 && method === 'GET') {
        const settings = stageSettings.getExecutionSettings(pathParts[2])
        return sendCors(res, 200, { settings })
      }

      // ── Execution Settings: update timeout + auto-retry ──────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'execution-settings' && pathParts.length === 4 && method === 'PUT') {
        const body = await readBody(req)
        const settings = stageSettings.updateExecutionSettings(pathParts[2], body)
        return sendCors(res, 200, { settings })
      }

            // ── Engine Models: curated model list per engine ─────────────────
      if (apiPath === 'engines/models' && method === 'GET') {
        // Refresh Cursor model list from CLI (cached 1hr)
        await fetchCursorModels()
        return sendCors(res, 200, { engines: {
          'openclaw': ENGINE_MODELS['openclaw'],
          'claude-code': ENGINE_MODELS['claude-code'],
          'cursor': ENGINE_MODELS['cursor'],
        }})
      }

      // ── Project Analytics: DB-driven metrics (no LLM cost) ──────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'analytics' && pathParts.length === 4 && method === 'GET') {
        const analytics = projects.getProjectAnalytics(pathParts[2])
        return sendCors(res, 200, analytics)
      }

      // ── Project Review: get existing Dex review ──────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'review' && pathParts.length === 4 && method === 'GET') {
        const review = projects.getProjectReview(pathParts[2])
        return sendCors(res, 200, { review })
      }

      // ── Project Review: trigger Dex review (costs tokens) ────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'dex-review' && pathParts.length === 4 && method === 'POST') {
        const projectId = pathParts[2]
        try {
          const analytics = projects.getProjectAnalytics(projectId)
          const project = projects.getProject(projectId)
          if (!project) return sendCors(res, 404, { error: 'Project not found' })

          // Build summary-only context for Dex review (token-efficient)
          const taskSummaries = analytics.tasks.map(t => ({
            title: t.title, stage: t.stage, status: t.status,
            department: t.department_id, attempts: t.attempt_count,
            cost: t.task_cost, tokens: t.task_tokens,
            engine: t.last_session_key?.startsWith('cli:') ?
              (t.last_session_key.includes('claude-code') ? 'Claude Code' : 'Cursor') : 'OpenClaw',
          }))

          // Get brief content for context
          const brief = db.prepare("SELECT content_json FROM briefs WHERE project_id = ? AND status = 'approved' ORDER BY version DESC LIMIT 1").get(projectId)
          const briefContent = brief ? JSON.parse(brief.content_json) : null

          // Get transcript summaries (not full transcripts)
          const transcriptSummaries = db.prepare(`
            SELECT t.title, tra.attempt, tra.transcript_summary, tra.result_text
            FROM task_run_attempts tra
            JOIN tasks t ON t.id = tra.task_id
            WHERE t.project_id = ? AND (tra.transcript_summary IS NOT NULL OR tra.result_text IS NOT NULL)
            ORDER BY t.sort_order, tra.attempt
          `).all(projectId)

          const reviewPrompt = buildDexReviewPrompt(project, briefContent, analytics.summary, taskSummaries, transcriptSummaries)

          // Send to OC gateway for review
          const { sendAndStream } = await import('./services/gatewayHttpClient.js')
          const sessionKey = 'dex-review:' + projectId + ':' + Date.now()
          const result = await sendAndStream(sessionKey, reviewPrompt, { model: null })

          if (result.error) {
            return sendCors(res, 500, { error: result.error })
          }

          // Parse the review response
          const parsed = parseDexReviewResponse(result.text)
          const review = projects.saveProjectReview(projectId, parsed.scorecard, parsed.summary, parsed.assessment)
          return sendCors(res, 200, { review })
        } catch (err) {
          console.error('[DexReview] Error:', err.message)
          return sendCors(res, 500, { error: err.message })
        }
      }

            // ── Task Attempts: list run attempts for a task ──────────────────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'attempts' && pathParts.length === 3 && method === 'GET') {
        const taskId = pathParts[1]
        const attempts = db.prepare(`
          SELECT id, attempt, session_key, tokens_input, tokens_output, cost_usd, model_used, status, started_at, completed_at, transcript_summary, result_text
          FROM task_run_attempts WHERE task_id = ? ORDER BY attempt
        `).all(taskId)
        return sendCors(res, 200, { attempts })
      }

      // ── CLI Transcript: read transcript events for a task attempt ──────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'transcript' && pathParts.length === 3 && method === 'GET') {
        const taskId = pathParts[1]
        const url = new URL(req.url, `http://${req.headers.host}`)
        const attempt = parseInt(url.searchParams.get('attempt') || '1', 10)
        const events = readTranscript(taskId, attempt)
        return sendCors(res, 200, { events, count: events.length })
      }

      // ── Pipeline: return project to ideas ───────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'return-to-ideas' && pathParts.length === 4 && method === 'POST') {
        const result = projects.returnToIdeas(pathParts[2])
        if (!result.ok) return sendCors(res, 400, result)
        return sendCors(res, 200, result)
      }

      // ── Pipeline: archive project ──────────────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'archive' && pathParts.length === 4 && method === 'POST') {
        const result = projects.archiveProject(pathParts[2])
        if (!result.ok) return sendCors(res, 400, result)
        return sendCors(res, 200, result)
      }

      // ── Pipeline: unarchive project ────────────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'unarchive' && pathParts.length === 4 && method === 'POST') {
        const result = projects.unarchiveProject(pathParts[2])
        if (!result.ok) return sendCors(res, 400, result)
        return sendCors(res, 200, result)
      }

      // ── Pipeline: delete project permanently ───────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'delete' && pathParts.length === 4 && method === 'DELETE') {
        const result = projects.deleteProject(pathParts[2])
        if (!result.ok) return sendCors(res, 400, result)
        return sendCors(res, 200, result)
      }

      // ── Pipeline: update published URL ──────────────────────────────────
      if (pathParts[0] === 'pipeline' && pathParts[1] === 'projects' && pathParts[2] && pathParts[3] === 'published-url' && pathParts.length === 4 && method === 'PUT') {
        const body = await readBody(req)
        const result = projects.updatePublishedUrl(pathParts[2], body.url)
        if (!result) return sendCors(res, 404, { error: 'Project not found' })
        return sendCors(res, 200, { project: result })
      }
      // ── Orchestrator: build task execution prompt ────────────────────────
      if (pathParts[0] === 'orchestrator' && pathParts[1] === 'task-prompt' && pathParts.length === 3 && method === 'GET') {
        try {
          const result = orchestrator.buildTaskPrompt(pathParts[2])
          // For scaffolding tasks, ensure git is initialised
          if (result.isEngineering && result.taskType === 'scaffolding' && result.projectPath) {
            await projects.gitInit(result.task.project_id).catch(() => {})
          }
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Orchestrator: build task generation prompt ─────────────────────────
      if (pathParts[0] === 'orchestrator' && pathParts[1] === 'generate-prompt' && pathParts.length === 3 && method === 'GET') {
        try {
          const result = orchestrator.buildTaskGenerationPrompt(pathParts[2])
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Orchestrator: create tasks from LLM response ──────────────────────
      if (apiPath === 'orchestrator/create-tasks' && method === 'POST') {
        const body = await readBody(req)
        try {
          const result = orchestrator.createTasksFromGeneration(body.projectId, body.llmResponse)
          return sendCors(res, 201, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Deliverables: create ──────────────────────────────────────────────
      if (apiPath === 'deliverables' && method === 'POST') {
        const body = await readBody(req)
        try {
          const deliverable = orchestrator.createDeliverable(body)
          return sendCors(res, 201, { deliverable })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Deliverables: get for task ────────────────────────────────────────
      if (pathParts[0] === 'deliverables' && pathParts[1] === 'task' && pathParts.length === 3 && method === 'GET') {
        const deliverable = orchestrator.getTaskDeliverable(pathParts[2])
        return sendCors(res, 200, { deliverable: deliverable || null })
      }

      // ── Deliverables: list for project ────────────────────────────────────
      if (pathParts[0] === 'deliverables' && pathParts[1] === 'project' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, { deliverables: orchestrator.getProjectDeliverables(pathParts[2]) })
      }

      // ── Deliverables: review (approve/reject) ─────────────────────────────
      if (pathParts[0] === 'deliverables' && pathParts[2] === 'review' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        try {
          const result = orchestrator.reviewDeliverable(pathParts[1], body.decision, body.notes)
          // Git commit after doc save (spec/design approval writes to disk)
          if (body.decision === 'approved') {
            const del = orchestrator.getDeliverable(pathParts[1])
            if (del?.project_id) {
              const task = tasks.getTask(del.task_id)
              if (task && (task.stage === 'spec' || task.stage === 'design')) {
                projects.gitCommitTask(del.project_id, del.task_id, task.title)
                  .catch(err => console.error('[Deliverable Review] Git commit failed:', err.message))
              }
              // Update project INDEX.md after any task approval
              try {
                projects.updateProjectIndex(del.project_id)
                projects.gitCommitTask(del.project_id, null, 'Update project index')
                  .catch(() => {})
              } catch (e) {
                console.error('[Deliverable Review] INDEX.md update failed:', e.message)
              }
            }
          }
          return sendCors(res, 200, { deliverable: result })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Orchestrator: project cost summary ────────────────────────────────
      if (pathParts[0] === 'orchestrator' && pathParts[1] === 'costs' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, orchestrator.getProjectCostSummary(pathParts[2]))
      }

      // ── Orchestrator: model pricing ───────────────────────────────────────
      if (pathParts[0] === 'orchestrator' && pathParts[1] === 'pricing' && pathParts.length === 3 && method === 'GET') {
        const pricing = orchestrator.getModelPricing(decodeURIComponent(pathParts[2]))
        return sendCors(res, 200, { pricing })
      }

      // ── Validation: run task validation checks ─────────────────────────────
      if (pathParts[0] === 'validation' && pathParts[1] === 'run' && pathParts.length === 3 && method === 'POST') {
        try {
          const taskId = pathParts[2]
          const task = tasks.getTask(taskId)
          if (!task) return sendCors(res, 404, { error: 'Task not found' })
          const result = await validation.validateTaskCompletion(task.project_id, taskId)
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 500, { error: err.message })
        }
      }
      // ── Validation: get file manifest for a project ────────────────────────
      if (pathParts[0] === 'validation' && pathParts[1] === 'files' && pathParts.length === 3 && method === 'GET') {
        try {
          const proj = projects.getDevOpsProject(pathParts[2])
          if (!proj) return sendCors(res, 404, { error: 'Project not found' })
          const manifest = await validation.getFileManifest(proj.path)
          return sendCors(res, 200, { files: manifest })
        } catch (err) {
          return sendCors(res, 500, { error: err.message })
        }
      }

      // ── Engineering: process task completion (validation loop) ─────────────
      if (pathParts[0] === 'engineering' && pathParts[1] === 'complete' && pathParts.length === 3 && method === 'POST') {
        try {
          const taskId = pathParts[2]
          const task = tasks.getTask(taskId)
          if (!task) return sendCors(res, 404, { error: 'Task not found' })
          const result = await orchestrator.processEngineeringCompletion(task.project_id, taskId)
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 500, { error: err.message })
        }
      }
      // ── Engineering: approve task (CEO) ────────────────────────────────────
      if (pathParts[0] === 'engineering' && pathParts[1] === 'approve' && pathParts.length === 3 && method === 'POST') {
        try {
          const result = await orchestrator.approveEngineeringTask(pathParts[2])
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Engineering: reject task with revert (CEO) ─────────────────────────
      if (pathParts[0] === 'engineering' && pathParts[1] === 'reject-revert' && pathParts.length === 3 && method === 'POST') {
        try {
          const body = await readBody(req)
          const result = await orchestrator.rejectEngineeringTaskWithRevert(pathParts[2], body.notes)
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Engineering: reject task with notes (CEO) ──────────────────────────
      if (pathParts[0] === 'engineering' && pathParts[1] === 'reject-notes' && pathParts.length === 3 && method === 'POST') {
        try {
          const body = await readBody(req)
          const result = await orchestrator.rejectEngineeringTaskWithNotes(pathParts[2], body.notes)
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }
      // ── Engineering: setup scaffolding (create dir + git init) ─────────────
      if (pathParts[0] === 'engineering' && pathParts[1] === 'scaffold' && pathParts.length === 3 && method === 'POST') {
        try {
          const result = await orchestrator.setupProjectScaffolding(pathParts[2])
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Impact: check brief staleness ──────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'staleness' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, impact.checkBriefStaleness(pathParts[2]))
      }

      // ── Impact: create assessment ─────────────────────────────────────────
      if (apiPath === 'impact/assessments' && method === 'POST') {
        const body = await readBody(req)
        try {
          const result = impact.createAssessment(body.projectId, body.fromBriefId, body.toBriefId)
          return sendCors(res, 201, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Impact: get assessment ────────────────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'assessments' && pathParts.length === 3 && method === 'GET') {
        const assessment = impact.getAssessment(pathParts[2])
        if (!assessment) return sendCors(res, 404, { error: 'Assessment not found' })
        return sendCors(res, 200, { assessment })
      }

      // ── Impact: active assessment for project ─────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'active' && pathParts.length === 3 && method === 'GET') {
        const assessment = impact.getActiveAssessment(pathParts[2])
        return sendCors(res, 200, { assessment })
      }

      // ── Impact: update assessment status ──────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'assessments' && pathParts[2] === 'status' && pathParts.length === 4 && method === 'POST') {
        const body = await readBody(req)
        try {
          impact.updateAssessmentStatus(pathParts[3], body.status)
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Impact: update assessment item (LLM fills these) ──────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'items' && pathParts.length === 3 && method === 'PATCH') {
        const body = await readBody(req)
        impact.updateAssessmentItem(pathParts[2], body)
        return sendCors(res, 200, { ok: true })
      }

      // ── Impact: CEO decision on item ──────────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'items' && pathParts[2] === 'decide' && pathParts.length === 4 && method === 'POST') {
        const body = await readBody(req)
        try {
          impact.decideOnItem(pathParts[3], body.decision, body.notes)
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Impact: add question ──────────────────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'questions' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const q = impact.addQuestion(pathParts[2], body.question)
        return sendCors(res, 201, q)
      }

      // ── Impact: answer question ───────────────────────────────────────────
      if (pathParts[0] === 'impact' && pathParts[1] === 'questions' && pathParts[2] === 'answer' && pathParts.length === 4 && method === 'POST') {
        const body = await readBody(req)
        const result = impact.answerQuestion(pathParts[3], body.answer)
        return sendCors(res, 200, result)
      }

      // ── Tasks: list (cross-project) ─────────────────────────────────────
      if (apiPath === 'tasks' && method === 'GET') {
        const params = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams)
        return sendCors(res, 200, tasks.getKanbanData(params))
      }

      // ── Tasks: create ─────────────────────────────────────────────────────
      if (apiPath === 'tasks' && method === 'POST') {
        const body = await readBody(req)
        try {
          const task = tasks.createTask(body)
          return sendCors(res, 201, { task })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Tasks: get one ────────────────────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts.length === 2 && method === 'GET') {
        const task = tasks.getTask(pathParts[1])
        if (!task) return sendCors(res, 404, { error: 'Task not found' })
        return sendCors(res, 200, { task })
      }

      // ── Tasks: update ─────────────────────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts.length === 2 && method === 'PATCH') {
        const body = await readBody(req)
        const task = tasks.updateTask(pathParts[1], body)
        if (!task) return sendCors(res, 404, { error: 'Task not found' })
        return sendCors(res, 200, { task })
      }

      // ── Tasks: reset (soft-delete deliverable, requeue, git revert if engineering) ──
      if (pathParts[0] === 'tasks' && pathParts[2] === 'reset' && pathParts.length === 3 && method === 'POST') {
        const result = await resetTask(pathParts[1])
        if (!result.ok) return sendCors(res, 400, { error: result.reason })
        return sendCors(res, 200, result)
      }

      // ── Tasks: transition status ──────────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'transition' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        try {
          const task = tasks.transitionTask(pathParts[1], body.status)
          return sendCors(res, 200, { task })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Tasks: delete ─────────────────────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts.length === 2 && method === 'DELETE') {
        try {
          tasks.deleteTask(pathParts[1])
          return sendCors(res, 200, { deleted: true })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Gates: validate advancement ───────────────────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'validate' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, gates.validateAdvancement(pathParts[2]))
      }

      // ── Gates: request advancement ────────────────────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'request' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const result = gates.requestAdvancement(pathParts[2], body)
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      // ── Gates: approve advancement ────────────────────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'approve' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const result = await gates.approveAdvancement(pathParts[2], body.notes)
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      // ── Gates: reject advancement ─────────────────────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'reject' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const result = gates.rejectAdvancement(pathParts[2], body.reason)
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      // ── Gates: send back (backward transition) ──────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'sendback' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const result = await gates.sendBack(pathParts[2], body.reason)
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      if (pathParts[0] === 'gates' && pathParts[1] === 'advance' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        const result = await gates.directAdvance(pathParts[2], body.notes)
        // Write phase summary + update INDEX on stage advancement
        if (result.ok && result.fromStage) {
          try {
            projects.writePhaseDoc(pathParts[2], result.fromStage)
            projects.updateProjectIndex(pathParts[2])
            projects.gitCommitTask(pathParts[2], null, `Stage complete: ${result.fromStage}`)
              .catch(() => {})
          } catch (e) {
            console.error('[Gate Advance] Phase doc/INDEX update failed:', e.message)
          }
        }
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      // ── Gates: pending list ───────────────────────────────────────────────
      if (apiPath === 'gates/pending' && method === 'GET') {
        return sendCors(res, 200, { gates: gates.getPendingGates() })
      }

      // ── Gates: history for project ────────────────────────────────────────
      if (pathParts[0] === 'gates' && pathParts[1] === 'history' && pathParts.length === 3 && method === 'GET') {
        return sendCors(res, 200, { history: gates.getGateHistory(pathParts[2]) })
      }

      // ── Departments: list ────────────────────────────────────────────────
      if (apiPath === 'departments' && method === 'GET') {
        return sendCors(res, 200, { departments: departments.listDepartments() })
      }

      // ── Departments: get one ──────────────────────────────────────────────
      if (pathParts[0] === 'departments' && pathParts.length === 2 && method === 'GET') {
        const dept = departments.getDepartment(pathParts[1])
        if (!dept) return sendCors(res, 404, { error: 'Department not found' })
        const stats = departments.getDepartmentStats(pathParts[1])
        return sendCors(res, 200, { department: dept, stats })
      }

      // ── Departments: update config ────────────────────────────────────────
      if (pathParts[0] === 'departments' && pathParts.length === 2 && method === 'PATCH') {
        const body = await readBody(req)
        const dept = departments.updateDepartment(pathParts[1], body)
        if (!dept) return sendCors(res, 404, { error: 'Department not found' })
        return sendCors(res, 200, { department: dept })
      }

      // ── Departments: get playbook ─────────────────────────────────────────
      if (pathParts[0] === 'departments' && pathParts[2] === 'playbook' && pathParts.length === 3 && method === 'GET') {
        const playbook = departments.getPlaybook(pathParts[1])
        return sendCors(res, 200, { playbook })
      }

      // ── Departments: update playbook ──────────────────────────────────────
      if (pathParts[0] === 'departments' && pathParts[2] === 'playbook' && pathParts.length === 3 && method === 'PUT') {
        const body = await readBody(req)
        const playbook = departments.updatePlaybook(pathParts[1], body)
        return sendCors(res, 200, { playbook })
      }


      // ── Task Runner: run single task ──────────────────────────────────────
      if (pathParts[0] === "tasks" && pathParts[2] === "run" && pathParts.length === 3 && method === "POST") {
        try {
          const taskId = pathParts[1]
          // Validate synchronously before responding — throws on invalid state
          const task = tasks.getTask(taskId)
          if (!task) return sendCors(res, 404, { error: 'Task not found' })
          const runningPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(task.project_id)
          if (runningPipeline) return sendCors(res, 409, { error: 'A pipeline is already running for this project' })
          const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(task.project_id)
          if (activeTask) return sendCors(res, 409, { error: `Task "${activeTask.title}" is already in progress` })
          if (task.status !== 'queued') return sendCors(res, 409, { error: `Task is in '${task.status}' status, not queued` })
          // Check preceding tasks in same stage are done (approved)
          const precedingIncomplete = db.prepare(`
            SELECT t.id, t.title, t.status FROM tasks t
            WHERE t.project_id = ? AND t.stage = ? AND t.sort_order < (
              SELECT sort_order FROM tasks WHERE id = ?
            ) AND t.status NOT IN ('done', 'skipped')
            ORDER BY t.sort_order LIMIT 1
          `).get(task.project_id, task.stage, taskId)
          if (precedingIncomplete) {
            return sendCors(res, 409, { error: `Cannot run: preceding task "${precedingIncomplete.title}" is ${precedingIncomplete.status} (must be approved first)` })
          }
          // Validation passed — respond 202 and execute in background
          sendCors(res, 202, { ok: true, message: 'Task execution started' })
          taskRunner.runTask(taskId).catch(err => {
            console.error(`[TaskRunner] Task ${taskId} execution error:`, err.message)
          })
          return
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Task Runner: abort task ───────────────────────────────────────────
      if (pathParts[0] === "tasks" && pathParts[2] === "abort" && pathParts.length === 3 && method === "POST") {
        try {
          await taskRunner.abortTask(pathParts[1])
          return sendCors(res, 200, { ok: true })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Pipeline: start ───────────────────────────────────────────────────
      if (pathParts[0] === "projects" && pathParts[2] === "pipeline" && pathParts[3] === "start" && pathParts.length === 4 && method === "POST") {
        try {
          const body = await readBody(req)
          const projectId = pathParts[1]
          const fromStage = body.fromStage
          if (!fromStage) return sendCors(res, 400, { error: 'fromStage is required' })
          // Validate synchronously
          const existingPipeline = db.prepare("SELECT id FROM pipeline_runs WHERE project_id = ? AND status = 'running'").get(projectId)
          if (existingPipeline) return sendCors(res, 409, { error: 'A pipeline is already running for this project' })
          const activeTask = db.prepare("SELECT id, title FROM tasks WHERE project_id = ? AND status = 'in_progress'").get(projectId)
          if (activeTask) return sendCors(res, 409, { error: `Task "${activeTask.title}" is already in progress` })
          // Validation passed — respond 202 and execute in background
          sendCors(res, 202, { ok: true, message: 'Pipeline started' })
          taskRunner.runPipeline(projectId, fromStage).catch(err => {
            console.error(`[TaskRunner] Pipeline error for ${projectId}:`, err.message)
          })
          return
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Pipeline: cancel ──────────────────────────────────────────────────
      if (pathParts[0] === "projects" && pathParts[2] === "pipeline" && pathParts[3] === "cancel" && pathParts.length === 4 && method === "POST") {
        try {
          const result = await taskRunner.cancelPipeline(pathParts[1])
          return sendCors(res, 200, { ok: true, ...result })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Pipeline: status ──────────────────────────────────────────────────
      if (pathParts[0] === "projects" && pathParts[2] === "pipeline" && pathParts[3] === "status" && pathParts.length === 4 && method === "GET") {
        const status = taskRunner.getPipelineStatus(pathParts[1])
        return sendCors(res, 200, status || { status: "none" })
      }

      // ── Pipeline: QA bug routing setting ──────────────────────────────────
      if (pathParts[0] === "projects" && pathParts[2] === "qa-routing" && pathParts.length === 3) {
        const projectId = pathParts[1]
        if (method === 'GET') {
          const routing = getQaBugRouting(projectId)
          return sendCors(res, 200, { routing })
        }
        if (method === 'PUT') {
          const body = await readBody(req)
          const routing = body?.routing
          if (!['pause', 'auto'].includes(routing)) return sendCors(res, 400, { error: 'routing must be pause or auto' })
          setQaBugRouting(projectId, routing)
          return sendCors(res, 200, { routing })
        }
      }

      // ── Pipeline: full run history (for log dialog) ──────────────────────
      if (pathParts[0] === "projects" && pathParts[2] === "pipeline" && pathParts[3] === "runs" && pathParts.length === 4 && method === "GET") {
        const runs = db.prepare(`
          SELECT id, project_id, status, current_stage, from_stage, tasks_completed, stages_completed,
                 total_cost_usd, error, log_json, started_at, updated_at, completed_at
          FROM pipeline_runs WHERE project_id = ? ORDER BY started_at DESC
        `).all(pathParts[1])
        const result = runs.map(r => ({ ...r, log: JSON.parse(r.log_json || '[]') }))
        return sendCors(res, 200, { runs: result })
      }

      // ── Pipeline: SSE events ──────────────────────────────────────────────
      if (apiPath === "pipeline/events" && method === "GET") {
        const rawQuery = (req.url || "").split("?")[1] || ""
        const params = new URLSearchParams(rawQuery)
        const projectId = params.get("projectId")
        if (!projectId) { res.writeHead(400); res.end("projectId required"); return }
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
          "Access-Control-Allow-Origin": "*",
        })
        res.write("event: connected\ndata: {}\n\n")
        taskRunner.addSseClient(projectId, res)
        return
      }

      // ── GitHub: create repo ───────────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'create' && pathParts.length === 3 && method === 'POST') {
        try {
          const result = await github.createGithubRepo(pathParts[2])
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── GitHub: link existing repo ────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'link' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        try {
          const result = await github.linkGithubRepo(pathParts[2], body.repoUrl)
          return sendCors(res, 200, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── GitHub: disconnect ────────────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'disconnect' && pathParts.length === 3 && method === 'POST') {
        return sendCors(res, 200, github.disconnectGithub(pathParts[2]))
      }

      // ── GitHub: push now ──────────────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'push' && pathParts.length === 3 && method === 'POST') {
        const result = await github.pushToGithub(pathParts[2])
        return sendCors(res, result.ok ? 200 : 400, result)
      }

      // ── GitHub: toggle auto-push ──────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'auto-push' && pathParts.length === 3 && method === 'POST') {
        const body = await readBody(req)
        return sendCors(res, 200, github.setGithubPushEnabled(pathParts[2], body.enabled))
      }

      // ── GitHub: get branch info ───────────────────────────────────────────
      if (pathParts[0] === 'github' && pathParts[1] === 'branch' && pathParts.length === 3 && method === 'GET') {
        const branch = await github.getCurrentBranch(pathParts[2])
        const activeBranch = await github.findActiveStageBranch(pathParts[2])
        return sendCors(res, 200, { currentBranch: branch, activeStageBranch: activeBranch })
      }

      // ── Import: check duplicate ───────────────────────────────────────────
      if (apiPath === 'import/check-duplicate' && method === 'POST') {
        const body = await readBody(req)
        return sendCors(res, 200, importService.checkDuplicate(body))
      }

      // ── Import: scan GitHub repo (clone first, then scan) ─────────────────
      if (apiPath === 'import/scan-github' && method === 'POST') {
        const body = await readBody(req)
        if (!body.repoUrl) return sendCors(res, 400, { error: 'repoUrl is required' })
        try {
          // Use lowercase slug (matches import slug generation)
          const rawName = (body.repoUrl.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '').split('/').pop()) || 'project'
          const slug = projects.ensureUniqueSlug(projects.generateSlug(rawName))
          const { join } = await import('node:path')
          const { homedir: hd } = await import('node:os')
          const targetDir = join(hd(), '.openclaw', 'workspace', 'projects', slug)
          const { existsSync: ex } = await import('node:fs')
          
          // Clone if not already there
          if (!ex(targetDir)) {
            await github.cloneRepo(body.repoUrl, slug)
          }
          
          // Scan the cloned directory
          const assessment = await importService.scanCodebase(targetDir, { mode: body.mode || 'claude' })
          return sendCors(res, 200, { assessment, clonedPath: targetDir, slug })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Import: scan codebase ─────────────────────────────────────────────
      if (apiPath === 'import/scan' && method === 'POST') {
        const body = await readBody(req)
        if (!body.path) return sendCors(res, 400, { error: 'path is required' })
        try {
          const assessment = await importService.scanCodebase(body.path, { mode: body.mode || 'claude' })
          return sendCors(res, 200, { assessment })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Import: from GitHub ───────────────────────────────────────────────
      if (apiPath === 'import/github' && method === 'POST') {
        const body = await readBody(req)
        if (!body.repoUrl) return sendCors(res, 400, { error: 'repoUrl is required' })
        try {
          const project = await importService.importFromGithub({
            repoUrl: body.repoUrl,
            name: body.name,
            assessment: body.assessment,
            startStage: body.startStage,
          })
          // Flag for auto-assessment in Project Chat
          if (project?.id) projectChat.setNeedsAssessment(project.id)
          return sendCors(res, 200, { project })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Import: from local path ───────────────────────────────────────────
      if (apiPath === 'import/local' && method === 'POST') {
        const body = await readBody(req)
        if (!body.path) return sendCors(res, 400, { error: 'path is required' })
        try {
          const project = importService.importProject({
            name: body.name || body.path.split('/').pop(),
            localPath: body.path,
            assessment: body.assessment,
            startStage: body.startStage,
          })
          // Flag for auto-assessment in Project Chat
          if (project?.id) projectChat.setNeedsAssessment(project.id)
          return sendCors(res, 200, { project })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── Manual work: detect commits ───────────────────────────────────────
      if (pathParts[0] === 'manual-work' && pathParts[1] === 'detect' && pathParts.length === 3 && method === 'GET') {
        const commits = await manualWork.detectManualCommits(pathParts[2])
        return sendCors(res, 200, { commits })
      }

      // ── Manual work: sync (detect + create tasks) ─────────────────────────
      if (pathParts[0] === 'manual-work' && pathParts[1] === 'sync' && pathParts.length === 3 && method === 'POST') {
        const commits = await manualWork.detectManualCommits(pathParts[2])
        const tasks = manualWork.createRetroactiveTasks(pathParts[2], commits)
        return sendCors(res, 200, { commits: commits.length, tasks })
      }

      // ── Manual work: check uncommitted changes ────────────────────────────
      if (pathParts[0] === 'manual-work' && pathParts[1] === 'check' && pathParts.length === 3 && method === 'GET') {
        const result = await manualWork.checkUncommittedChanges(pathParts[2])
        return sendCors(res, 200, result)
      }

      // ── "I'll Do This": claim task ─────────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'claim' && pathParts.length === 3 && method === 'POST') {
        try {
          const task = manualWork.claimTask(pathParts[1])
          return sendCors(res, 200, { task })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── "I'll Do This": unclaim task ───────────────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'unclaim' && pathParts.length === 3 && method === 'POST') {
        try {
          const task = manualWork.unclaimTask(pathParts[1])
          return sendCors(res, 200, { task })
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }

      // ── "I'll Do This": complete manual task ───────────────────────────────
      if (pathParts[0] === 'tasks' && pathParts[2] === 'complete-manual' && pathParts.length === 3 && method === 'POST') {
        try {
          const result = await manualWork.completeManualTask(pathParts[1])
          return sendCors(res, result.ok ? 200 : 400, result)
        } catch (err) {
          return sendCors(res, 400, { error: err.message })
        }
      }


      // ── Costs: credits ──────────────────────────────────────────────────
      if (apiPath === 'costs/credits' && method === 'GET') {
        const [claude, cursor, gateway, codex] = await Promise.all([
          costs.getClaudeUsage(),
          costs.getCursorUsage(),
          costs.getDailySpend(),
          costs.getCodexUsage(),
        ])

        const response = {}

        if (claude) {
          response.claude = {
            windows: claude.windows,
            extraUsage: claude.extraUsage,
            plan: 'max',
          }
        }

        if (cursor) {
          const plan = cursor.individualUsage?.plan
          const onDemand = cursor.individualUsage?.onDemand
          response.cursor = {
            plan: plan ? {
              totalPercentUsed: plan.totalPercentUsed ?? 0,
              apiPercentUsed: plan.apiPercentUsed ?? 0,
              used: plan.used ?? 0,
              limit: plan.limit ?? 0,
              bonus: plan.breakdown?.bonus ?? 0,
              total: plan.breakdown?.total ?? plan.limit ?? 0,
            } : null,
            onDemand: onDemand ? { used: onDemand.used ?? 0, limit: onDemand.limit ?? 0 } : null,
            membershipType: cursor.membershipType,
            billingCycleStart: cursor.billingCycleStart,
            billingCycleEnd: cursor.billingCycleEnd,
          }
        }

        if (gateway) {
          response.gateway = gateway
        }

        if (codex) {
          response.codex = {
            windows: codex.windows ?? [],
            credits: codex.credits ?? null,
            source: codex.source ?? 'oauth',
            plan: codex.plan ?? null,
            email: codex.email ?? null,
          }
        }

        return sendCors(res, 200, response)
      }

            sendCors(res, 404, { error: 'Not found' })
    } catch (err) {
      console.error('[Project Studio API]', err)
      sendCors(res, 500, { error: err.message || 'Internal error' })
    }
    return
  }

  // ── Static preview for projects ──────────────────────────────────────
  if (url.startsWith('/preview/')) {
    const parts = url.slice(9).split('/') // after "/preview/"
    const projectId = parts[0]
    const filePath = decodeURIComponent(parts.slice(1).join('/')) || 'index.html'

    if (!projectId || !filePath) {
      res.writeHead(400); res.end('Missing project or file path'); return
    }

    const project = projects.getProject(projectId)
    if (!project?.path) {
      res.writeHead(404); res.end('Project not found'); return
    }

    const { resolve: resolvePath } = await import('node:path')
    const root = project.path.replace(/^~/, homedir())
    const abs = resolvePath(root, filePath)
    if (!abs.startsWith(root)) {
      res.writeHead(403); res.end('Forbidden'); return
    }

    try {
      const content = await readFile(abs)
      const ext = filePath.split('.').pop()?.toLowerCase() || ''
      const mimeTypes = {
        html: 'text/html', htm: 'text/html',
        css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
        json: 'application/json', xml: 'application/xml',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
        gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
        woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
        mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
        mp4: 'video/mp4', webm: 'video/webm',
        pdf: 'application/pdf', zip: 'application/zip',
        txt: 'text/plain', md: 'text/plain',
      }
      const mime = mimeTypes[ext] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': content.length,
        'Cache-Control': 'no-cache',
      })
      res.end(content)
    } catch (err) {
      res.writeHead(404); res.end('File not found')
    }
    return
  }

  // Non-API HTTP
  res.writeHead(404)
  res.end()
})

// Handle WebSocket upgrades for /gateway-ws
server.on('upgrade', (request, socket, head) => {
  const pathname = request.url?.split('?')[0] || ''
  if (pathname === '/gateway-ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request)
    })
  } else {
    socket.destroy()
  }
})

wss.on('error', (err) => {
  console.error('[Project Studio] WebSocket server error:', err.message)
})

wss.on('connection', (clientWs, req) => {
  console.log('[Project Studio] Client WebSocket connected')
  let gatewayUrl = null
  let token = null
  let ocWs = null
  let handshakeDone = false
  let clientReady = false

  // ── Terminal PTY (multiplexed over gateway WS) ──
  let termPty = null

  function spawnTerminal(cols, rows) {
    if (termPty) return // already open
    const shell = process.env.SHELL || '/bin/bash'
    termPty = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: cols || 80,
      rows: rows || 24,
      cwd: process.env.HOME || '/home/paul',
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    })
    console.log(`[Terminal] PTY spawned (pid=${termPty.pid})`)

    termPty.onData((d) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'terminal.data', data: d }))
      }
    })
    termPty.onExit(({ exitCode }) => {
      console.log(`[Terminal] PTY exited (code=${exitCode})`)
      termPty = null
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'terminal.exited', code: exitCode }))
      }
    })
  }

  function killTerminal() {
    if (termPty) {
      console.log(`[Terminal] Killing PTY (pid=${termPty.pid})`)
      termPty.kill()
      termPty = null
    }
  }

  function handleTerminalMessage(msg) {
    switch (msg.type) {
      case 'terminal.open':
        spawnTerminal(msg.cols, msg.rows)
        return true
      case 'terminal.input':
        if (termPty && typeof msg.data === 'string') termPty.write(msg.data)
        return true
      case 'terminal.resize':
        if (termPty && typeof msg.cols === 'number' && typeof msg.rows === 'number') {
          termPty.resize(Math.max(1, msg.cols), Math.max(1, msg.rows))
        }
        return true
      case 'terminal.close':
        killTerminal()
        return true
      default:
        return false
    }
  }

  clientWs.on('message', (data) => {
    // Check for terminal messages first (before gateway init check)
    try {
      const parsed = JSON.parse(data.toString())
      if (parsed.type?.startsWith('terminal.')) {
        handleTerminalMessage(parsed)
        return
      }
    } catch { /* not JSON or not terminal — fall through */ }

    if (!clientReady) {
      try {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'init' && msg.gatewayUrl && msg.token) {
          gatewayUrl = msg.gatewayUrl
          token = msg.token
          clientReady = true
          // Send allowed origin so gateway.controlUi.allowedOrigins accepts the connection
          ocWs = new WebSocket(gatewayUrl, { headers: { Origin: 'http://localhost:9091' } })
          // Wait for gateway's pre-connect challenge; then send single connect with device + real nonce
          // (gateway requires device in first connect and validates nonce, so we cannot send connect on open)
          ocWs.on('message', (ocData) => {
            const frame = JSON.parse(ocData.toString())
            if (frame.type === 'event' && frame.event === 'connect.challenge') {
              const nonce = frame.payload?.nonce
              if (nonce) sendConnect(ocWs, token, nonce)
              return
            }
            if (frame.type === 'res' && frame.id === ocWs.connectId) {
              ocWs.connectId = null
              handshakeDone = frame.ok
              if (!frame.ok) {
                clientWs.close(1008, frame.error?.message || 'Connect rejected')
                ocWs.close()
                return
              }
            }
            if (handshakeDone && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(ocData.toString())
            }
          })
          ocWs.on('close', (code, reason) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              // 1004, 1005, 1006 are reserved and cannot be sent in a close frame; use 1011 for abnormal closure
              const safeCode = (typeof code === 'number' && ![1004, 1005, 1006].includes(code)) ? code : 1011
              const safeReason = reason ? Buffer.from(reason.toString()).slice(0, 123) : ""; clientWs.close(safeCode, safeReason)
            }
          })
          ocWs.on('error', (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const safeMsg = err.message ? err.message.slice(0, 123) : "error"; clientWs.close(1011, safeMsg)
            }
          })
          return
        }
      } catch (e) {
        clientWs.close(1008, 'First message must be { type: "init", gatewayUrl, token }')
        return
      }
    }
    if (handshakeDone && ocWs && ocWs.readyState === WebSocket.OPEN) {
      ocWs.send(data)
    }
  })

  clientWs.on('close', () => {
    killTerminal()
    if (ocWs && ocWs.readyState === WebSocket.OPEN) ocWs.close()
  })
})


// ─── Dex Review Helpers ─────────────────────────────────────────────────

function buildDexReviewPrompt(project, briefContent, summary, taskSummaries, transcriptSummaries) {
  const sections = []
  sections.push('# Project Review Request')
  sections.push('')
  sections.push(`You are reviewing the project **${project.name}** for quality, cost-efficiency, and completeness.`)
  sections.push('')

  if (briefContent) {
    sections.push('## Project Brief')
    if (briefContent.description) sections.push(`**Description:** ${briefContent.description}`)
    if (briefContent.problem) sections.push(`**Problem:** ${briefContent.problem}`)
    if (briefContent.features?.must?.length) sections.push(`**Must-Have:** ${briefContent.features.must.join(', ')}`)
    sections.push('')
  }

  sections.push('## Metrics Summary')
  sections.push(`- **Tasks:** ${summary.done_tasks}/${summary.total_tasks} completed`)
  sections.push(`- **Total Cost:** $${summary.total_cost.toFixed(2)}`)
  sections.push(`- **Total Tokens:** ${(summary.total_tokens_input + summary.total_tokens_output).toLocaleString()}`)
  sections.push(`- **Duration:** ${Math.round(summary.total_duration_s / 60)}m`)
  sections.push(`- **First-Pass Rate:** ${(summary.first_pass_rate * 100).toFixed(0)}%`)
  sections.push(`- **Quality Score:** ${summary.quality_score.toFixed(1)}/5`)
  sections.push('')

  sections.push('## Task Summaries')
  for (const t of taskSummaries) {
    sections.push(`- **${t.title}** [${t.stage}/${t.department}] — ${t.status}, ${t.attempts} attempt(s), $${(t.cost || 0).toFixed(3)}, via ${t.engine}`)
  }
  sections.push('')

  if (transcriptSummaries.length > 0) {
    sections.push('## Transcript Summaries (abbreviated)')
    for (const ts of transcriptSummaries.slice(0, 20)) {
      const summary = ts.transcript_summary || ts.result_text || ''
      if (summary) {
        sections.push(`### ${ts.title} (attempt ${ts.attempt})`)
        sections.push(summary.slice(0, 500))
        sections.push('')
      }
    }
  }

  sections.push('## Instructions')
  sections.push('')
  sections.push('Produce a review with exactly 3 sections, each clearly marked:')
  sections.push('')
  sections.push('### SCORECARD')
  sections.push('A JSON array (one object per task):')
  sections.push('```json')
  sections.push('[{"task": "...", "engine": "...", "score": 1-5, "notes": "..."}]')
  sections.push('```')
  sections.push('Scoring: 5=first-pass clean, 4=resumed+fixed, 3=retried, 2=manual fix needed, 1=still blocked')
  sections.push('')
  sections.push('### SUMMARY')
  sections.push('A JSON object:')
  sections.push('```json')
  sections.push('{"overall_score": N, "total_cost": N, "total_tokens": N, "total_duration_s": N, "first_pass_rate": N, "rejection_rate": N, "top_issues": [...], "recommendations": [...]}')
  sections.push('```')
  sections.push('')
  sections.push('### ASSESSMENT')
  sections.push('A markdown analysis (200-500 words) covering:')
  sections.push('- What went well')
  sections.push('- What went wrong')
  sections.push('- Specific recommendations for improving the pipeline')
  sections.push('- Engine comparison if multiple engines were used')
  sections.push('- Whether the brief requirements were met')

  return sections.join('\n')
}

function parseDexReviewResponse(text) {
  const result = {
    scorecard: [],
    summary: { overall_score: 0, total_cost: 0, total_tokens: 0, total_duration_s: 0, first_pass_rate: 0, rejection_rate: 0, top_issues: [], recommendations: [] },
    assessment: '',
  }

  try {
    // Extract SCORECARD JSON
    const scorecardMatch = text.match(/### SCORECARD[\s\S]*?```json\s*([\s\S]*?)```/)
    if (scorecardMatch) {
      result.scorecard = JSON.parse(scorecardMatch[1].trim())
    }

    // Extract SUMMARY JSON
    const summaryMatch = text.match(/### SUMMARY[\s\S]*?```json\s*([\s\S]*?)```/)
    if (summaryMatch) {
      result.summary = JSON.parse(summaryMatch[1].trim())
    }

    // Extract ASSESSMENT (everything after ### ASSESSMENT)
    const assessmentMatch = text.match(/### ASSESSMENT\s*([\s\S]*)/)
    if (assessmentMatch) {
      result.assessment = assessmentMatch[1].trim()
    }
  } catch (err) {
    console.warn('[DexReview] Failed to parse review response:', err.message)
    // Store raw text as assessment fallback
    result.assessment = text
  }

  return result
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Project Studio] WebSocket proxy on ws://0.0.0.0:${PORT}/gateway-ws`)
  console.log(`[Project Studio] HTTP API on http://0.0.0.0:${PORT}/api/ (prompts, app-state, health)`)
})
