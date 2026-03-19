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
import * as data from './dataLayer.js'

const execAsync = promisify(execChild)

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


// Projects registry — defines all known projects and their systemd service names
const PROJECTS = [
  {
    id: 'mission-control',
    name: 'Mission Control',
    description: 'Lightweight dashboard for managing OpenClaw',
    tech: ['React', 'Vite', 'TypeScript', 'Tailwind'],
    service: 'mission-control-dev',
    ports: [{ label: 'UI', port: 9090 }, { label: 'Proxy', port: 9091 }],
    location: '~/.openclaw/workspace/projects/mission-control',
    repo: 'ctrl-alt-paul/Mission-Control',
  },
  {
    id: 'bankaroo',
    name: 'Bankaroo',
    description: 'CDR-first bill and cashflow manager',
    tech: ['TBD'],
    service: 'bankaroo-dev',
    ports: [],
    location: '~/.openclaw/workspace/projects/bankaroo',
    repo: null,
  },
]

// Run a systemctl --user command safely; returns { ok, output, error }
async function systemctlUser(action, service) {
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
      // Projects — list all with systemd status
      if (apiPath === 'projects' && method === 'GET') {
        const results = await Promise.all(
          PROJECTS.map(async (p) => {
            const [{ output }, git] = await Promise.all([
              systemctlUser('status', p.service),
              getGitStatus(p.location, p.repo),
            ])
            const state = parseServiceState(output)
            return { ...p, state, git }
          })
        )
        return sendCors(res, 200, { projects: results })
      }
      // Projects — service action (start/stop/restart)
      if (pathParts[0] === 'projects' && pathParts.length === 3 && pathParts[2] === 'action' && method === 'POST') {
        const projectId = decodeURIComponent(pathParts[1])
        const project = PROJECTS.find(p => p.id === projectId)
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        const body = await readBody(req)
        const action = body.action
        if (!['start', 'stop', 'restart'].includes(action)) return sendCors(res, 400, { error: 'Invalid action' })
        const result = await systemctlUser(action, project.service)
        if (!result.ok) return sendCors(res, 500, { error: result.error })
        // Return updated state after action
        const { output: statusOutput } = await systemctlUser('status', project.service)
        const state = parseServiceState(statusOutput)
        return sendCors(res, 200, { ok: true, state })
      }
      // Projects — logs
      if (pathParts[0] === 'projects' && pathParts.length === 3 && pathParts[2] === 'logs' && method === 'GET') {
        const projectId = decodeURIComponent(pathParts[1])
        const project = PROJECTS.find(p => p.id === projectId)
        if (!project) return sendCors(res, 404, { error: 'Project not found' })
        const logs = await getServiceLogs(project.service)
        return sendCors(res, 200, { logs })
      }
            sendCors(res, 404, { error: 'Not found' })
    } catch (err) {
      console.error('[Mission Control API]', err)
      sendCors(res, 500, { error: err.message || 'Internal error' })
    }
    return
  }

  // Non-API HTTP
  res.writeHead(404)
  res.end()
})

// Handle only WebSocket upgrade for /gateway-ws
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
  console.error('[Mission Control proxy] WebSocket server error:', err.message)
})

wss.on('connection', (clientWs, req) => {
  console.log('[Mission Control proxy] Client WebSocket connected')
  let gatewayUrl = null
  let token = null
  let ocWs = null
  let handshakeDone = false
  let clientReady = false

  clientWs.on('message', (data) => {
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
    if (ocWs && ocWs.readyState === WebSocket.OPEN) ocWs.close()
  })
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Mission Control proxy] WebSocket proxy on ws://0.0.0.0:${PORT}/gateway-ws`)
  console.log(`[Mission Control proxy] HTTP API on http://0.0.0.0:${PORT}/api/ (prompts, app-state, health)`)
})
