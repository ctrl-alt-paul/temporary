/**
 * L9 #003 — publish_static_site toolbelt tool.
 *
 * Verifies registry integration, validateInput contract, dispatch happy path,
 * path-traversal guard, missing-directory guard, URL-parse failure, and that
 * the tool reads its three settings (binary, default_client, timeout_sec).
 *
 * `node:child_process.execFile` is mocked so the test does not require the
 * `here-now` binary on PATH; the mock asserts the binary + arg list + timeout
 * the tool builds before invoking it.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { join } from 'path'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'node:os'

const MIGRATIONS_DIR = join(__dirname, '..', 'server', 'db', 'migrations')

// Stub execFile via the publishing module's `__test__` seam so we don't need
// to mock node:child_process (vi.mock interception of `node:` specifiers is
// flaky and projectService also imports from child_process for unrelated
// reasons).
let lastCall: { binary: string, args: string[], options: any } | null = null
let cannedStdout = ''
let throwOnNext: Error | null = null

const stubExecFile = async (binary: string, args: string[], options: any) => {
  lastCall = { binary, args, options }
  if (throwOnNext) {
    const err = throwOnNext
    throwOnNext = null
    throw err
  }
  return { stdout: cannedStdout, stderr: '' }
}

let sqlite: any
let toolRegistry: any
let publishing: any
let settingsService: any
let tmpDir: string
let projectDir: string

beforeAll(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'l9-publish-static-site-'))
  sqlite = await import('../server/db/sqlite.js')
  sqlite.initDb(join(tmpDir, 'test.db'), MIGRATIONS_DIR)
  toolRegistry = await import('../server/services/dex/toolRegistry/index.js')
  publishing = await import('../server/services/dex/toolRegistry/publishing.js')
  settingsService = await import('../server/services/dex/settingsService.js')
  publishing.__test__.setExecFileImpl(stubExecFile)
})

afterAll(() => {
  try { publishing.__test__.resetExecFileImpl() } catch { /* ignore */ }
  try { sqlite.closeDb?.() } catch { /* ignore */ }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

beforeEach(() => {
  lastCall = null
  cannedStdout = ''
  throwOnNext = null
  const db = sqlite.getDb()
  db.prepare('DELETE FROM projects').run()
  db.prepare('DELETE FROM audit_log').run()

  // Fresh project directory under the tmpDir for each test; insert into
  // projects with that absolute path so resolveProjectPath returns it.
  projectDir = join(tmpDir, `project-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  mkdirSync(join(projectDir, 'docs', 'design', 'wireframes'), { recursive: true })
  writeFileSync(join(projectDir, 'docs', 'design', 'wireframes', 'index.html'), '<html></html>')
  db.prepare('INSERT INTO projects (id, name, slug, path, stage) VALUES (?, ?, ?, ?, ?)').run(
    'p-test', 'Test Project', 'test-project', projectDir, 'design',
  )
})

const tool = () => toolRegistry.findTool('publish_static_site')

describe('publish_static_site — registry integration', () => {
  it('is registered and exposed via findTool', () => {
    expect(tool()).toBeDefined()
    expect(tool().name).toBe('publish_static_site')
    expect(toolRegistry.listToolNames()).toContain('publish_static_site')
  })

  it('lives under capability_group=publishing with severity=warn and danger_zone=false', () => {
    const t = tool()
    expect(t.capability_group).toBe('publishing')
    expect(t.severity).toBe('warn')
    expect(t.danger_zone).toBe(false)
    expect(t.requires_approval_in).toEqual([])
  })

  it('compensating_action declares no revert (here.now publishes are visible immediately)', () => {
    const action = tool().compensating_action()
    expect(action.type).toBe('none')
    expect(action.reason).toMatch(/unpublish/i)
  })
})

describe('publish_static_site — validateInput', () => {
  it('rejects missing project_id', () => {
    const r = tool().validateInput({ dir: 'docs/design/wireframes' })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toMatch(/project_id required/)
  })

  it('rejects missing dir', () => {
    const r = tool().validateInput({ project_id: 'p-test' })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toMatch(/dir required/)
  })

  it('rejects absolute dir', () => {
    const r = tool().validateInput({ project_id: 'p-test', dir: '/abs/path' })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toMatch(/relative to project root/)
  })

  it('accepts a relative dir', () => {
    const r = tool().validateInput({ project_id: 'p-test', dir: 'docs/design/wireframes' })
    expect(r.ok).toBe(true)
    expect(r.errors).toEqual([])
  })
})

describe('publish_static_site — dispatch happy path', () => {
  it('shells out to the configured binary with --client and parses the URL', async () => {
    cannedStdout = 'Uploading…\nPublished: https://my-app.here.now/\n'
    const result = await tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes' })
    expect(result.url).toBe('https://my-app.here.now')
    expect(result.stdout).toContain('Published: https://my-app.here.now/')
    expect(lastCall).not.toBeNull()
    expect(lastCall!.binary).toBe('here-now')
    expect(lastCall!.args[0]).toBe(join(projectDir, 'docs', 'design', 'wireframes'))
    expect(lastCall!.args).toContain('--client')
    expect(lastCall!.args).toContain('openclaw')
    expect(lastCall!.options.timeout).toBe(60_000)
  })

  it('honours per-call client override when provided', async () => {
    cannedStdout = 'Published: https://other.here.now/\n'
    await tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes', client: 'partner-x' })
    expect(lastCall!.args).toContain('partner-x')
    expect(lastCall!.args).not.toContain('openclaw')
  })

  it('reads binary + default_client + timeout_sec from dex_settings when present', async () => {
    settingsService.set('publish_static_site.binary', '/opt/custom/here-now')
    settingsService.set('publish_static_site.default_client', 'tenant-y')
    settingsService.set('publish_static_site.timeout_sec', 12)
    try {
      cannedStdout = 'Published: https://custom.here.now/\n'
      await tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes' })
      expect(lastCall!.binary).toBe('/opt/custom/here-now')
      expect(lastCall!.args).toContain('tenant-y')
      expect(lastCall!.options.timeout).toBe(12_000)
    } finally {
      settingsService.set('publish_static_site.binary', 'here-now')
      settingsService.set('publish_static_site.default_client', 'openclaw')
      settingsService.set('publish_static_site.timeout_sec', 60)
    }
  })

  it('strips trailing punctuation + slash from the parsed URL', async () => {
    cannedStdout = 'Published: https://trim.here.now/.\n'
    const result = await tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes' })
    expect(result.url).toBe('https://trim.here.now')
  })
})

describe('publish_static_site — failure modes', () => {
  it('throws when project not found', async () => {
    await expect(
      tool().dispatch({ project_id: 'does-not-exist', dir: 'docs/design/wireframes' }),
    ).rejects.toThrow(/project has no path|does-not-exist/)
  })

  it('throws when dir escapes project root', async () => {
    await expect(
      tool().dispatch({ project_id: 'p-test', dir: '../escape' }),
    ).rejects.toThrow(/escapes project root/)
  })

  it('throws when dir does not exist', async () => {
    await expect(
      tool().dispatch({ project_id: 'p-test', dir: 'docs/missing' }),
    ).rejects.toThrow(/does not exist or is not a directory/)
  })

  it('throws when stdout has no here.now URL', async () => {
    cannedStdout = 'Uploaded but the response was unexpected.\n'
    await expect(
      tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes' }),
    ).rejects.toThrow(/no here\.now URL/)
  })

  it('propagates ENOENT from execFile (binary missing)', async () => {
    throwOnNext = Object.assign(new Error('spawn here-now ENOENT'), { code: 'ENOENT' })
    await expect(
      tool().dispatch({ project_id: 'p-test', dir: 'docs/design/wireframes' }),
    ).rejects.toThrow(/ENOENT/)
  })
})
