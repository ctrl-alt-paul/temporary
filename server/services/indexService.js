/**
 * @module server/services/indexService
 * INDEX.md generation for project directories — file tree summary with heuristic descriptions.
 * Extracted from projectService.js (R31).
 */
import { getDb } from '../db/sqlite.js'
import { resolveProjectPath } from './fileBrowserService.js'
import { existsSync, readdirSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { join, extname, relative } from 'node:path'

export const SKIP_DIRS_INDEX = new Set(['.git', 'node_modules', '.next', '.vite', 'dist', '.cache', '__pycache__', '.turbo'])

// ─── Helpers ───────────────────────────────────────────────────────────

function safeParseTechStack(val) {
  if (!val) return []
  if (Array.isArray(val)) return val
  try {
    const parsed = JSON.parse(val)
    if (Array.isArray(parsed)) return parsed
    if (typeof parsed === 'string') return [parsed]
    return []
  } catch {
    return [val]
  }
}

/**
 * Generate a one-line description from a file path.
 * Pure heuristic — no LLM needed.
 */
function describeFile(relPath, name) {
  const ext = extname(name).toLowerCase()
  const parent = relPath.split('/').slice(0, -1).join('/')

  // Docs — use parent folder as context
  if (parent.startsWith('docs/design')) return name.replace('.md', '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
  if (parent.startsWith('docs/phase_docs')) return name.replace('.md', '').replace(/-/g, ' ').replace(/^\d+-/, '')
  if (parent.startsWith('docs/architecture')) return 'Architecture decisions and patterns'
  if (parent.startsWith('docs/api')) return name.replace('.md', '').replace(/-/g, ' ') + ' API documentation'
  if (parent.startsWith('docs/backend')) return name.replace('.md', '').replace(/-/g, ' ') + ' backend documentation'
  if (parent.startsWith('docs/engine')) return name.replace('.md', '').replace(/-/g, ' ') + ' engine documentation'
  if (parent.startsWith('docs/services')) return name.replace('.md', '').replace(/-/g, ' ') + ' service documentation'
  if (parent.startsWith('docs/ui')) return name.replace('.md', '').replace(/-/g, ' ') + ' UI documentation'
  if (parent.startsWith('docs/shared')) return name.replace('.md', '').replace(/-/g, ' ') + ' shared documentation'
  if (parent.startsWith('docs/types')) return name.replace('.md', '').replace(/-/g, ' ') + ' type documentation'
  if (parent.startsWith('docs/dev_only')) return name.replace('.md', '').replace(/-/g, ' ') + ' dev documentation'
  if (parent === 'docs') {
    if (name === 'brief.md') return 'Product brief'
    if (name === 'spec.md') return 'Product spec'
    if (name === 'INDEX.md') return null // skip self
    return name.replace('.md', '').replace(/-/g, ' ')
  }

  // Source files — derive from path
  const stem = name.replace(/\.(ts|tsx|js|jsx|py|rb|go|rs|java|vue|svelte)$/, '')
  const humanName = stem.replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')

  if (parent.startsWith('src/server/routes') || parent.startsWith('src/routes')) return `${humanName} routes`
  if (parent.startsWith('src/server/services') || parent.startsWith('src/services')) return `${humanName} service`
  if (parent.startsWith('src/server/db') || parent.startsWith('src/db')) return `${humanName} database`
  if (parent.startsWith('src/server/middleware')) return `${humanName} middleware`
  if (parent.startsWith('src/server')) return `${humanName} server module`
  if (parent.startsWith('src/ui/pages') || parent.startsWith('src/pages')) return `${humanName} page`
  if (parent.startsWith('src/ui/components') || parent.startsWith('src/components')) return `${humanName} component`
  if (parent.startsWith('src/ui')) return `${humanName} UI module`
  if (parent.startsWith('src/shared') || parent.startsWith('src/lib')) return `${humanName} shared module`
  if (parent.startsWith('src')) return `${humanName} source module`

  // Tests
  if (parent.startsWith('tests') || parent.startsWith('test')) return `${humanName} tests`

  // Scripts
  if (parent.startsWith('scripts')) return `${humanName} script`

  // Config files
  if (name === 'package.json') return 'Node.js package config'
  if (name === 'tsconfig.json') return 'TypeScript config'
  if (name === 'vite.config.ts' || name === 'vite.config.js') return 'Vite build config'
  if (name === '.gitignore') return null // skip
  if (name === 'README.md') return 'Project readme'

  // Root-level files
  if (ext === '.html') return `${humanName} HTML file`
  if (ext === '.css') return `${humanName} stylesheet`
  if (ext === '.js' || ext === '.ts') return `${humanName} script`

  return humanName || name
}

// ─── Index Generation ──────────────────────────────────────────────────

/**
 * Rebuild docs/INDEX.md from the project's file tree and DB config.
 */
export function updateProjectIndex(projectId) {
  const db = getDb()
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project?.path) return false

  const root = resolveProjectPath(project.path)
  if (!root || !existsSync(root)) return false

  const techStack = safeParseTechStack(project.tech_stack)

  // Walk file tree
  const categories = {
    context: [],    // docs/brief.md, docs/spec.md, docs/phase_docs/
    design: [],     // docs/design/
    architecture: [],// docs/architecture/
    docs: [],       // docs/{other}/
    source: [],     // src/
    tests: [],      // tests/
    scripts: [],    // scripts/
    root: [],       // root-level files
  }

  function walk(dir) {
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const item of items) {
      if (SKIP_DIRS_INDEX.has(item.name)) continue
      if (item.name.startsWith('.')) continue

      const fullPath = join(dir, item.name)
      const relPath = relative(root, fullPath)

      if (item.isDirectory()) {
        walk(fullPath)
      } else {
        const desc = describeFile(relPath, item.name)
        if (!desc) continue // skip files like .gitignore, INDEX.md

        const parent = relPath.split('/').slice(0, -1).join('/')
        const size = (() => { try { return statSync(fullPath).size } catch { return 0 } })()
        const sizeStr = size > 1024 ? `${(size / 1024).toFixed(0)}KB` : `${size}B`
        const entry = `${relPath} — ${desc} (${sizeStr})`

        if (relPath === 'docs/brief.md' || relPath === 'docs/spec.md' || parent === 'docs/phase_docs') {
          categories.context.push(entry)
        } else if (parent.startsWith('docs/design')) {
          categories.design.push(entry)
        } else if (parent.startsWith('docs/architecture')) {
          categories.architecture.push(entry)
        } else if (parent.startsWith('docs/')) {
          categories.docs.push(entry)
        } else if (parent.startsWith('src') || parent.startsWith('lib')) {
          categories.source.push(entry)
        } else if (parent.startsWith('tests') || parent.startsWith('test')) {
          categories.tests.push(entry)
        } else if (parent.startsWith('scripts')) {
          categories.scripts.push(entry)
        } else {
          categories.root.push(entry)
        }
      }
    }
  }

  walk(root)

  // Build INDEX.md
  const lines = [`# Project Index — ${project.name}\n`]

  // Config
  lines.push('## Config')
  if (project.runtime_type) lines.push(`- Runtime: ${project.runtime_type}`)
  if (techStack.length) lines.push(`- Tech: ${techStack.join(', ')}`)
  if (project.service_name) lines.push(`- Service: ${project.service_name}`)
  if (project.port) lines.push(`- Port: ${project.port}`)
  lines.push('')

  const addSection = (title, entries) => {
    if (entries.length === 0) return
    lines.push(`## ${title}`)
    entries.sort().forEach(e => lines.push(e))
    lines.push('')
  }

  addSection('Project Context', categories.context)
  addSection('Design', categories.design)
  addSection('Architecture', categories.architecture)
  addSection('Documentation', categories.docs)
  addSection('Source', categories.source)
  addSection('Tests', categories.tests)
  addSection('Scripts', categories.scripts)
  addSection('Root Files', categories.root)

  // Write
  const indexPath = join(root, 'docs', 'INDEX.md')
  const docsDir = join(root, 'docs')
  if (!existsSync(docsDir)) mkdirSync(docsDir, { recursive: true })
  writeFileSync(indexPath, lines.join('\n'))

  return true
}
