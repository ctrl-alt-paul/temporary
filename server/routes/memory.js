/**
 * Memory routes — qmd status, search, file listing, read/write, reindex.
 * @module server/routes/memory
 */

import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, writeFile, stat } from 'node:fs/promises'
import { qmdCmd, resolveWorkspacePath, parseQmdStatus, parseQmdSearch, listMemoryFiles } from '../services/memoryService.js'

const execAsync = promisify(execChild)

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // Status
  router.get('/api/memory/status', async (req, res) => {
    try {
      const { stdout } = await execAsync(qmdCmd("status 2>/dev/null"), { timeout: 8000 })
      const parsed = parseQmdStatus(stdout)
      res.json(200, { ok: true, ...parsed, raw: stdout })
    } catch (err) {
      res.json(200, { ok: false, error: err.message })
    }
  })

  // Search
  router.get('/api/memory/search', async (req, res) => {
    const q = req.query.q || ''
    if (!q.trim()) return res.json(400, { error: 'Missing q param' })
    try {
      const { stdout } = await execAsync(
        qmdCmd(`search ${JSON.stringify(q)} -c workspace 2>/dev/null`),
        { timeout: 10000 }
      )
      const results = parseQmdSearch(stdout)
      res.json(200, { ok: true, results, query: q })
    } catch (err) {
      res.json(200, { ok: false, results: [], error: err.message })
    }
  })

  // List files
  router.get('/api/memory/files', async (req, res) => {
    const files = await listMemoryFiles()
    res.json(200, { ok: true, files })
  })

  // Read file
  router.get('/api/memory/file', async (req, res) => {
    const relPath = req.query.path || ''
    if (!relPath) return res.json(400, { error: 'Missing path param' })
    try {
      const abs = resolveWorkspacePath(relPath)
      const content = await readFile(abs, 'utf-8')
      const s = await stat(abs)
      res.json(200, { ok: true, path: relPath, content, mtime: s.mtime.toISOString() })
    } catch (err) {
      if (err.message === 'Path outside workspace') return res.json(403, { error: 'Forbidden' })
      if (err.code === 'ENOENT') return res.json(404, { error: 'File not found' })
      res.json(500, { error: err.message })
    }
  })

  // Write file
  router.put('/api/memory/file', async (req, res) => {
    const relPath = req.query.path || ''
    if (!relPath) return res.json(400, { error: 'Missing path param' })
    const WRITABLE = ['MEMORY.md', 'context/projects.md', 'context/biz.md', 'context/ideas.md', 'context/current-focus.md']
    const isWritable = WRITABLE.includes(relPath) || relPath.startsWith('memory/')
    if (!isWritable) return res.json(403, { error: 'File not writable via UI' })
    try {
      const abs = resolveWorkspacePath(relPath)
      if (typeof req.body.content !== 'string') return res.json(400, { error: 'Missing content' })
      await writeFile(abs, req.body.content, 'utf-8')
      res.json(200, { ok: true })
    } catch (err) {
      if (err.message === 'Path outside workspace') return res.json(403, { error: 'Forbidden' })
      res.json(500, { error: err.message })
    }
  })

  // Reindex
  router.post('/api/memory/reindex', async (req, res) => {
    try {
      await execAsync(qmdCmd("update 2>/dev/null"), { timeout: 30000 })
      await execAsync(qmdCmd("embed 2>/dev/null"), { timeout: 60000 })
      res.json(200, { ok: true })
    } catch (err) {
      res.json(500, { error: err.message })
    }
  })
}
