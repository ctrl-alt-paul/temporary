/**
 * Cost Service — fetches usage data from Claude, Cursor, Codex, MiniMax, and Gateway.
 * Each source is independently cached and gracefully degrades to null on failure.
 */
import { readFile, copyFile, writeFile } from 'node:fs/promises'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import Database from 'better-sqlite3'
import { gatewayRpc } from './gatewayWsUtil.js'

const cache = {
  claude: { data: null, lastGood: null, expiresAt: 0 },
  cursor: { data: null, lastGood: null, expiresAt: 0 },
  gateway: { data: null, lastGood: null, expiresAt: 0 },
  codex: { data: null, lastGood: null, expiresAt: 0 },
  minimax: { data: null, lastGood: null, expiresAt: 0 },
}

const OPENCLAW_DIR = join(homedir(), '.openclaw')
const OPENCLAW_MODELS_PATH = join(OPENCLAW_DIR, 'agents', 'main', 'agent', 'models.json')
const OPENCLAW_AUTH_PROFILES_PATH = join(OPENCLAW_DIR, 'agents', 'main', 'agent', 'auth-profiles.json')
const OPENCLAW_CONFIG_PATH = join(OPENCLAW_DIR, 'openclaw.json')
const CLAUDE_CREDENTIALS_PATH = join(homedir(), '.claude', '.credentials.json')
const CLAUDE_USAGE_OAUTH_URL = 'https://api.anthropic.com/api/oauth/usage'
const CLAUDE_CACHE_TTL_MS = 300_000
const CLAUDE_CACHE_FILE = join(tmpdir(), 'ps-claude-usage-cache.json')
const FIREFOX_COOKIES_DB = '/home/paul/snap/firefox/common/.mozilla/firefox/19bs4nak.default/cookies.sqlite'
const CURSOR_USAGE_URL = 'https://cursor.com/api/usage-summary'
const CURSOR_CACHE_TTL_MS = 120_000
const CODEX_AUTH_PATH = join(homedir(), '.codex', 'auth.json')
const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage'
const CODEX_CACHE_TTL_MS = 300_000
const MINIMAX_CACHE_TTL_MS = 300_000
const GATEWAY_CACHE_TTL_MS = 60_000
const OC_AUTH_PROFILES_PATH = join(homedir(), '.openclaw', 'agents', 'main', 'agent', 'auth-profiles.json')
const OC_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json')

function parseClaudeBody(body, overageData) {
  const windowMap = [
    { key: 'five_hour', label: 'Session' },
    { key: 'seven_day', label: 'Week' },
    { key: 'seven_day_sonnet', label: 'Sonnet' },
    { key: 'seven_day_opus', label: 'Opus' },
  ]
  const windows = windowMap
    .filter((w) => body[w.key] != null)
    .map((w) => ({
      label: w.label,
      utilization: body[w.key].utilization ?? 0,
      resetsAt: body[w.key].resets_at ?? null,
    }))

  const rawUsed = overageData?.used_credits ?? body.extra_usage?.used_credits ?? 0
  const rawLimit = overageData?.monthly_credit_limit ?? body.extra_usage?.monthly_limit ?? null

  return {
    windows,
    extraUsage: body.extra_usage ? {
      isEnabled: body.extra_usage.is_enabled ?? false,
      usedCredits: Number(rawUsed) / 100,
      monthlyLimit: rawLimit == null ? null : Number(rawLimit) / 100,
      currency: overageData?.currency ?? 'AUD',
    } : null,
  }
}

async function fetchClaudeViaOAuth() {
  const raw = await readFile(CLAUDE_CREDENTIALS_PATH, 'utf-8')
  const creds = JSON.parse(raw)
  const oauth = creds?.claudeAiOauth
  if (!oauth?.accessToken) return null

  const resp = await fetch(CLAUDE_USAGE_OAUTH_URL, {
    headers: { 'Authorization': `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' },
  })
  if (resp.status === 429) return 'rate_limited'
  if (!resp.ok) return null
  return parseClaudeBody(await resp.json(), null)
}

async function fetchClaudeViaCookie() {
  const tmpDb = join(tmpdir(), `ps-claude-cookies-${Date.now()}.sqlite`)
  await copyFile(FIREFOX_COOKIES_DB, tmpDb)
  const db = new Database(tmpDb, { readonly: true, fileMustExist: true })
  const rows = db.prepare(`
    SELECT name, value FROM moz_cookies 
    WHERE host IN ('.claude.ai', 'claude.ai')
    AND name NOT IN ('__cf_bm', '_dd_s', '_fbp')
    AND (expiry > ${Math.floor(Date.now() / 1000)} OR expiry > 9999999999)
  `).all()
  const orgRow = db.prepare("SELECT value FROM moz_cookies WHERE name = 'lastActiveOrg' AND host = '.claude.ai'").get()
  db.close()
  import('node:fs').then(fs => fs.unlink(tmpDb, () => {})).catch(() => {})

  if (!orgRow?.value || !rows.length) return null
  const cookieHeaders = {
    'Cookie': rows.map((r) => `${r.name}=${r.value}`).join('; '),
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
    'Accept': 'application/json',
    'Referer': 'https://claude.ai/',
  }

  const usageResp = await fetch(`https://claude.ai/api/organizations/${orgRow.value}/usage`, { headers: cookieHeaders })
  if (!usageResp.ok) return null
  const usageBody = await usageResp.json()

  let overageData = null
  try {
    const overageResp = await fetch(`https://claude.ai/api/organizations/${orgRow.value}/overage_spend_limit`, { headers: cookieHeaders })
    if (overageResp.ok) overageData = await overageResp.json()
  } catch {}

  return parseClaudeBody(usageBody, overageData)
}

export async function getClaudeUsage() {
  const now = Date.now()
  if (cache.claude.data && now < cache.claude.expiresAt) return cache.claude.data

  if (!cache.claude.lastGood) {
    try {
      cache.claude.lastGood = JSON.parse(await readFile(CLAUDE_CACHE_FILE, 'utf-8'))
    } catch {}
  }

  try {
    let result = await fetchClaudeViaOAuth()
    if (result === 'rate_limited' || result === null) result = await fetchClaudeViaCookie()
    if (!result) {
      cache.claude.expiresAt = now + 60_000
      return cache.claude.lastGood ?? null
    }
    cache.claude.data = result
    cache.claude.lastGood = result
    cache.claude.expiresAt = now + CLAUDE_CACHE_TTL_MS
    writeFile(CLAUDE_CACHE_FILE, JSON.stringify(result), 'utf-8').catch(() => {})
    return result
  } catch {
    cache.claude.expiresAt = now + 60_000
    return cache.claude.lastGood ?? null
  }
}

export async function getCursorUsage() {
  const now = Date.now()
  if (cache.cursor.data && now < cache.cursor.expiresAt) return cache.cursor.data

  try {
    const tmpDb = join(tmpdir(), `ps-cursor-cookies-${Date.now()}.sqlite`)
    await copyFile(FIREFOX_COOKIES_DB, tmpDb)
    const db = new Database(tmpDb, { readonly: true, fileMustExist: true })
    const row = db.prepare('SELECT value FROM moz_cookies WHERE name = ? AND host = ?')
      .get('WorkosCursorSessionToken', 'cursor.com')
    db.close()
    import('node:fs').then(fs => fs.unlink(tmpDb, () => {})).catch(() => {})
    if (!row?.value) return null

    const resp = await fetch(CURSOR_USAGE_URL, {
      headers: {
        'Cookie': `WorkosCursorSessionToken=${decodeURIComponent(row.value)}`,
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
        'Accept': 'application/json',
      },
    })
    if (!resp.ok) return cache.cursor.lastGood ?? null

    const body = await resp.json()
    const result = {
      individualUsage: body.individualUsage ?? null,
      billingCycleStart: body.billingCycleStart ?? null,
      billingCycleEnd: body.billingCycleEnd ?? null,
      membershipType: body.membershipType ?? null,
    }
    cache.cursor.data = result
    cache.cursor.lastGood = result
    cache.cursor.expiresAt = now + CURSOR_CACHE_TTL_MS
    return result
  } catch {
    return cache.cursor.lastGood ?? null
  }
}

function formatUnixReset(seconds) {
  if (!seconds) return null
  return new Date(Number(seconds) * 1000).toISOString()
}

function parseCodexOAuth(body) {
  const windows = []
  const primary = body?.rate_limit?.primary_window
  const secondary = body?.rate_limit?.secondary_window
  const review = body?.code_review_rate_limit?.primary_window

  if (primary) {
    windows.push({
      label: 'Session',
      utilization: Number(primary.used_percent ?? 0),
      resetsAt: formatUnixReset(primary.reset_at),
    })
  }
  if (secondary) {
    windows.push({
      label: 'Week',
      utilization: Number(secondary.used_percent ?? 0),
      resetsAt: formatUnixReset(secondary.reset_at),
    })
  }
  if (review) {
    windows.push({
      label: 'Review',
      utilization: Number(review.used_percent ?? 0),
      resetsAt: formatUnixReset(review.reset_at),
    })
  }

  const credits = body?.credits ? {
    used: 0,
    limit: body.credits.unlimited ? null : Number(body.credits.balance ?? 0),
    currency: 'USD',
    balance: Number(body.credits.balance ?? 0),
    hasCredits: Boolean(body.credits.has_credits),
    unlimited: Boolean(body.credits.unlimited),
  } : null

  return {
    windows,
    credits,
    source: 'oauth',
    plan: body?.plan_type ?? null,
    email: body?.email ?? null,
  }
}

async function fetchCodexViaOAuth() {
  const raw = await readFile(CODEX_AUTH_PATH, 'utf-8')
  const auth = JSON.parse(raw)
  const token = auth?.tokens?.access_token ?? auth?.access_token ?? auth?.accessToken ?? auth?.token
  if (!token) return null

  const resp = await fetch(CODEX_USAGE_URL, {
    headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
  })
  if (!resp.ok) return null
  return parseCodexOAuth(await resp.json())
}

async function fetchCodexViaCli() {
  return await new Promise((resolve) => {
    const proc = spawn('codex', ['-s', 'read-only', '-a', 'untrusted', 'app-server'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, HOME: homedir() },
    })

    let stdout = ''
    proc.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    const timer = setTimeout(() => {
      proc.kill()
      resolve(null)
    }, 8000)

    const rpc = (id, method, params = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
    proc.stdin.write(rpc(1, 'initialize', { clientInfo: { name: 'project-studio', version: '1.0.0' } }))
    proc.stdin.write(rpc(2, 'account/read'))
    proc.stdin.write(rpc(3, 'account/rateLimits/read'))
    proc.stdin.end()

    proc.on('close', () => {
      clearTimeout(timer)
      try {
        const responses = {}
        for (const line of stdout.split('\n').filter(Boolean)) {
          const parsed = JSON.parse(line)
          if (parsed.id) responses[parsed.id] = parsed.result
        }
        const account = responses[2]
        const rateLimits = responses[3]
        if (!account && !rateLimits) return resolve(null)

        const windows = []
        const primary = rateLimits?.primary_window ?? rateLimits?.session
        const secondary = rateLimits?.secondary_window ?? rateLimits?.weekly
        if (primary) windows.push({ label: 'Session', utilization: Number(primary.used_percent ?? primary.utilization ?? 0), resetsAt: formatUnixReset(primary.reset_at) ?? primary.resets_at ?? null })
        if (secondary) windows.push({ label: 'Week', utilization: Number(secondary.used_percent ?? secondary.utilization ?? 0), resetsAt: formatUnixReset(secondary.reset_at) ?? secondary.resets_at ?? null })

        resolve({
          windows,
          credits: account?.credits ? {
            used: Number(account.credits.used ?? 0),
            limit: account.credits.limit == null ? null : Number(account.credits.limit),
            currency: account.credits.currency ?? 'USD',
            balance: Number(account.credits.balance ?? 0),
            hasCredits: Boolean(account.credits.hasCredits ?? account.credits.has_credits),
            unlimited: Boolean(account.credits.unlimited),
          } : null,
          source: 'cli',
          plan: account?.planType ?? account?.plan ?? null,
          email: account?.email ?? null,
        })
      } catch {
        resolve(null)
      }
    })

    proc.on('error', () => {
      clearTimeout(timer)
      resolve(null)
    })
  })
}


/**
 * Read MiniMax provider config from OpenClaw files.
 */
function readMiniMaxProviderConfig() {
  try {
    let provider = null
    if (existsSync(OC_CONFIG_PATH)) {
      const config = JSON.parse(readFileSync(OC_CONFIG_PATH, 'utf-8'))
      provider = config?.models?.providers?.minimax ?? null
    }
    if (!provider && existsSync(OPENCLAW_MODELS_PATH)) {
      const models = JSON.parse(readFileSync(OPENCLAW_MODELS_PATH, 'utf-8'))
      provider = models?.providers?.minimax ?? null
    }

    let profile = null
    let profileKey = 'minimax:default'
    if (existsSync(OC_AUTH_PROFILES_PATH)) {
      const auth = JSON.parse(readFileSync(OC_AUTH_PROFILES_PATH, 'utf-8'))
      profileKey = auth?.lastGood?.minimax ?? 'minimax:default'
      profile = auth?.profiles?.[profileKey] ?? auth?.profiles?.['minimax:default'] ?? null
    }

    const apiKey = provider?.apiKey ?? profile?.key ?? profile?.token ?? null
    return {
      apiKey,
      profileKey,
      baseUrl: provider?.baseUrl ?? null,
      models: provider?.models ?? [],
      groupId: provider?.groupId ?? provider?.groupID ?? profile?.groupId ?? profile?.groupID ?? null,
    }
  } catch {
    return { apiKey: null, profileKey: null, baseUrl: null, models: [], groupId: null }
  }
}

function detectMiniMaxRegion(baseUrl) {
  const value = String(baseUrl || '').toLowerCase()
  if (value.includes('minimaxi.com')) return 'china-mainland'
  return 'global'
}

function getMiniMaxRemainsUrl(region) {
  return region === 'china-mainland'
    ? 'https://api.minimaxi.com/v1/api/openplatform/coding_plan/remains'
    : 'https://api.minimax.io/v1/api/openplatform/coding_plan/remains'
}

function parseMiniMaxRemains(body) {
  const entries = Array.isArray(body?.model_remains) ? body.model_remains : []
  if (!entries.length) return null

  const windows = []
  const models = []

  for (const entry of entries) {
    const label = entry.model_name ?? 'MiniMax'
    const sessionTotal = Number(entry.current_interval_total_count ?? 0)
    const sessionRemaining = Number(entry.current_interval_usage_count ?? 0)
    const weekTotal = Number(entry.current_weekly_total_count ?? 0)
    const weekRemaining = Number(entry.current_weekly_usage_count ?? 0)
    const sessionUsed = sessionTotal > 0 ? sessionTotal - sessionRemaining : 0
    const weekUsed = weekTotal > 0 ? weekTotal - weekRemaining : 0
    const sessionPercent = sessionTotal > 0 ? (sessionUsed / sessionTotal) * 100 : null
    const weekPercent = weekTotal > 0 ? (weekUsed / weekTotal) * 100 : null
    const sessionReset = entry.end_time ? new Date(Number(entry.end_time)).toISOString() : null
    const weekReset = entry.weekly_end_time ? new Date(Number(entry.weekly_end_time)).toISOString() : null

    models.push({
      label,
      sessionTotal,
      sessionRemaining,
      sessionUsed,
      weekTotal,
      weekRemaining,
      weekUsed,
      sessionReset,
      weekReset,
    })

    if (sessionTotal > 0) {
      windows.push({
        label: `${label} · 5h`,
        utilization: sessionPercent ?? 0,
        resetsAt: sessionReset,
      })
    }
    if (weekTotal > 0) {
      windows.push({
        label: `${label} · Week`,
        utilization: weekPercent ?? 0,
        resetsAt: weekReset,
      })
    }
  }

  return {
    source: 'api',
    accountType: 'token-plan',
    plan: 'Coding Plan',
    windows,
    models,
    balance: null,
  }
}

async function fetchMiniMaxApiUsage() {
  const config = readMiniMaxProviderConfig()
  if (!config.apiKey) return null

  const region = detectMiniMaxRegion(config.baseUrl)
  const url = new URL(getMiniMaxRemainsUrl(region))
  if (config.groupId) url.searchParams.set('GroupId', config.groupId)

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'MM-API-Source': 'ProjectStudio',
    },
  })

  const raw = await resp.text()
  let body = null
  try { body = JSON.parse(raw) } catch {}

  if (!resp.ok) {
    return {
      error: {
        status: resp.status,
        body: raw.slice(0, 1000),
      },
      config,
    }
  }

  if (body?.base_resp?.status_code && body.base_resp.status_code !== 0) {
    return {
      error: {
        status: 200,
        body: JSON.stringify(body).slice(0, 1000),
        code: body.base_resp.status_code,
        message: body.base_resp.status_msg ?? null,
      },
      config,
    }
  }

  return {
    data: parseMiniMaxRemains(body),
    config,
  }
}

/**
 * Aggregate MiniMax usage using the actual Coding Plan remains endpoint.
 */
export async function getMiniMaxUsage() {
  const now = Date.now()
  if (cache.minimax.data && now < cache.minimax.expiresAt) return cache.minimax.data

  try {
    const apiResult = await fetchMiniMaxApiUsage()
    if (!apiResult) {
      cache.minimax.expiresAt = now + 60_000
      return cache.minimax.lastGood ?? null
    }

    if (apiResult.error) {
      const result = {
        windows: [],
        models: [],
        balance: null,
        plan: 'Coding Plan',
        accountType: 'token-plan',
        source: 'api',
        authProfile: apiResult.config.profileKey ?? null,
        error: apiResult.error,
      }
      cache.minimax.data = result
      cache.minimax.lastGood = result
      cache.minimax.expiresAt = now + 60_000
      return result
    }

    const result = {
      ...apiResult.data,
      authProfile: apiResult.config.profileKey ?? null,
    }
    cache.minimax.data = result
    cache.minimax.lastGood = result
    cache.minimax.expiresAt = now + MINIMAX_CACHE_TTL_MS
    return result
  } catch (error) {
    const result = {
      windows: [],
      models: [],
      balance: null,
      plan: 'Coding Plan',
      accountType: 'token-plan',
      source: 'api',
      error: { status: 0, body: String(error?.message ?? error) },
    }
    cache.minimax.data = result
    cache.minimax.lastGood = result
    cache.minimax.expiresAt = now + 60_000
    return result
  }
}

export async function getCodexUsage() {
  const now = Date.now()
  if (cache.codex.data && now < cache.codex.expiresAt) return cache.codex.data

  try {
    let result = await fetchCodexViaOAuth().catch(() => null)
    if (!result) result = await fetchCodexViaCli().catch(() => null)
    if (!result) {
      cache.codex.expiresAt = now + 60_000
      return cache.codex.lastGood ?? null
    }
    cache.codex.data = result
    cache.codex.lastGood = result
    cache.codex.expiresAt = now + CODEX_CACHE_TTL_MS
    return result
  } catch {
    cache.codex.expiresAt = now + 60_000
    return cache.codex.lastGood ?? null
  }
}

export async function getDailySpend() {
  const now = Date.now()
  if (cache.gateway.data && now < cache.gateway.expiresAt) return cache.gateway.data

  try {
    const payload = await gatewayRpc('sessions.list', {})
    const sessions = payload?.sessions ?? []
    const todayAEST = new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane' })

    let todayUsd = 0
    let sessionCount = 0
    for (const s of sessions) {
      if (!s.startedAt) continue
      const sessionDay = new Date(s.startedAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane' })
      if (sessionDay === todayAEST) {
        todayUsd += s.estimatedCostUsd ?? 0
        sessionCount += 1
      }
    }

    const result = { todayUsd: Math.round(todayUsd * 100) / 100, sessionCount }
    cache.gateway.data = result
    cache.gateway.lastGood = result
    cache.gateway.expiresAt = now + GATEWAY_CACHE_TTL_MS
    return result
  } catch {
    return cache.gateway.lastGood ?? null
  }
}

/**
 * Get a combined credits overview from all providers.
 * @returns {Promise<Object>}
 */
export async function getCreditsOverview() {
  const [claude, cursor, gateway, codex, minimax] = await Promise.all([
    getClaudeUsage(),
    getCursorUsage(),
    getDailySpend(),
    getCodexUsage(),
    getMiniMaxUsage(),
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

  if (minimax) {
    response.minimax = {
      windows: minimax.windows ?? [],
      models: minimax.models ?? [],
      balance: minimax.balance ?? null,
      plan: minimax.plan ?? null,
      accountType: minimax.accountType ?? null,
      source: minimax.source ?? 'api',
      authProfile: minimax.authProfile ?? null,
      error: minimax.error ?? null,
    }
  }

  return response
}
