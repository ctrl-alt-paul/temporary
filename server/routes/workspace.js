/**
 * Workspace Browser routes — browse, read, search, edit, create, rename, delete
 * files within the ~/.openclaw workspace. All operations path-locked to workspace root.
 * @module server/routes/workspace
 */
import * as ws from '../services/workspaceBrowserService.js'

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  // ─── Read-only endpoints ────────────────────────────────────────────

  /** Get workspace file tree (optionally scoped to a sub-path). */
  router.get('/api/workspace/tree', (req, res) => {
    const relativePath = req.query.path || ''
    const tree = ws.getWorkspaceTree(relativePath)
    if (!tree) return res.json(404, { error: 'Directory not found' })
    res.json(200, { tree })
  })

  /** Get workspace file content. */
  router.get('/api/workspace/file', (req, res) => {
    const filePath = req.query.path
    if (!filePath) return res.json(400, { error: 'Missing path parameter' })
    const result = ws.getWorkspaceFileContent(filePath)
    if (!result) return res.json(404, { error: 'File not found' })
    res.json(200, result)
  })

  /** Search files/folders by name within workspace. */
  router.get('/api/workspace/search', (req, res) => {
    const query = req.query.q
    if (!query) return res.json(400, { error: 'Missing q parameter' })
    const results = ws.searchWorkspace(query)
    res.json(200, { results })
  })

  // ─── Mutating endpoints ─────────────────────────────────────────────

  /** Write/create a text file. */
  router.put('/api/workspace/file', (req, res) => {
    const { path: filePath, content } = req.body
    if (!filePath) return res.json(400, { error: 'Missing path' })
    if (typeof content !== 'string') return res.json(400, { error: 'Content must be a string' })
    const result = ws.writeWorkspaceFile(filePath, content)
    res.json(result.ok ? 200 : 400, result)
  })

  /** Create a new folder. */
  router.post('/api/workspace/folder', (req, res) => {
    const { path: folderPath } = req.body
    if (!folderPath) return res.json(400, { error: 'Missing path' })
    const result = ws.createWorkspaceFolder(folderPath)
    res.json(result.ok ? 201 : 400, result)
  })

  /** Rename a file or folder. */
  router.post('/api/workspace/rename', (req, res) => {
    const { oldPath, newPath } = req.body
    if (!oldPath || !newPath) return res.json(400, { error: 'Missing oldPath or newPath' })
    const result = ws.renameWorkspaceItem(oldPath, newPath)
    res.json(result.ok ? 200 : 400, result)
  })

  /** Delete a file or folder (requires confirmation token in body). */
  router.post('/api/workspace/delete', (req, res) => {
    const { path: itemPath, confirm } = req.body
    if (!itemPath) return res.json(400, { error: 'Missing path' })
    if (confirm !== true) return res.json(400, { error: 'Deletion requires confirm: true' })
    const result = ws.deleteWorkspaceItem(itemPath)
    res.json(result.ok ? 200 : 400, result)
  })

  // ─── Clipboard endpoints ────────────────────────────────────────────

  /** Check if a destination path already exists (conflict detection). */
  router.get('/api/workspace/conflict', (req, res) => {
    const destPath = req.query.path
    if (!destPath) return res.json(400, { error: 'Missing path parameter' })
    res.json(200, ws.checkConflict(destPath))
  })

  /** Copy a file or folder within the workspace. */
  router.post('/api/workspace/copy', (req, res) => {
    const { src, dest, overwrite } = req.body
    if (!src || !dest) return res.json(400, { error: 'Missing src or dest' })
    const result = ws.copyWorkspaceItem(src, dest, overwrite === true)
    res.json(result.ok ? 200 : 400, result)
  })

  /** Move (cut+paste) a file or folder within the workspace. */
  router.post('/api/workspace/move', (req, res) => {
    const { src, dest, overwrite } = req.body
    if (!src || !dest) return res.json(400, { error: 'Missing src or dest' })
    const result = ws.moveWorkspaceItem(src, dest, overwrite === true)
    res.json(result.ok ? 200 : 400, result)
  })

  /** Duplicate a file or folder (auto-suffixed copy in same directory). */
  router.post('/api/workspace/duplicate', (req, res) => {
    const { path: itemPath } = req.body
    if (!itemPath) return res.json(400, { error: 'Missing path' })
    const result = ws.duplicateWorkspaceItem(itemPath)
    res.json(result.ok ? 200 : 400, result)
  })
}
