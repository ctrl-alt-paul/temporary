/**
 * Preview route — static file serving for project previews.
 * @module server/routes/preview
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import * as projects from '../services/projectService.js'

const MIME_TYPES = {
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

/** @param {import('../router.js').createRouter} router */
export default function register(router) {
  router.get('/preview/:projectId/*', async (req, res) => {
    const projectId = req.params.projectId
    const filePath = req.params['*'] || 'index.html'

    if (!projectId || !filePath) {
      res.writeHead(400); res.end('Missing project or file path'); return
    }

    const project = projects.getProject(projectId)
    if (!project?.path) {
      res.writeHead(404); res.end('Project not found'); return
    }

    const root = project.path.replace(/^~/, homedir())
    const abs = resolve(root, filePath)
    if (!abs.startsWith(root)) {
      res.writeHead(403); res.end('Forbidden'); return
    }

    try {
      const content = await readFile(abs)
      const ext = filePath.split('.').pop()?.toLowerCase() || ''
      const mime = MIME_TYPES[ext] || 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': content.length,
        'Cache-Control': 'no-cache',
      })
      res.end(content)
    } catch {
      res.writeHead(404); res.end('File not found')
    }
  })
}
