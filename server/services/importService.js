/**
 * Import Service — scan, assess, and create projects from GitHub repos or local paths.
 * Uses Claude Code CLI for codebase scanning (with cost confirmation in frontend).
 */
import { getDb } from '../db/sqlite.js'
import { randomUUID } from 'crypto'
import { exec as execChild, execSync } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, writeFileSync, symlinkSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve as resolvePath } from 'node:path'
import { homedir } from 'node:os'
import { generateSlug, ensureUniqueSlug, resolveProjectPath, updateProjectIndex, PROJECT_STAGES } from './projectService.js'
import { cloneRepo, detectDefaultBranch } from './githubService.js'

const execAsync = promisify(execChild)

// ─── Duplicate Detection ────────────────────────────────────────────────

/**
 * Check if a project with this path or GitHub repo already exists.
 * Returns { duplicate: boolean, existingProject?: object }
 */
export function checkDuplicate({ path, githubRepo }) {
  const db = getDb()

  if (path) {
    const byPath = db.prepare('SELECT id, name FROM projects WHERE path = ?').get(path)
    if (byPath) return { duplicate: true, existingProject: byPath }
  }

  if (githubRepo) {
    // Normalise: strip github.com prefix, .git suffix
    let slug = githubRepo
    if (slug.includes('github.com/')) {
      slug = slug.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
    }
    const byRepo = db.prepare('SELECT id, name FROM projects WHERE github_repo = ?').get(slug)
    if (byRepo) return { duplicate: true, existingProject: byRepo }
  }

  return { duplicate: false }
}

// ─── Scan Codebase ──────────────────────────────────────────────────────

/**
 * Scan a local directory using Claude Code CLI.
 * Returns structured assessment JSON.
 * This is the expensive operation — frontend should confirm cost first.
 */
export async function scanCodebase(dirPath, { mode = 'claude' } = {}) {
  if (!existsSync(dirPath)) {
    throw new Error(`Directory not found: ${dirPath}`)
  }

  // Basic mode — fast filesystem scan, no AI
  if (mode === 'basic') {
    console.log('[Import] Running basic scan (user selected)')
    return basicScan(dirPath)
  }

  // Claude Code mode — full AI analysis, no timeout
  const scanPrompt = `Analyze this codebase. Report:
- tech_stack: array of technologies (e.g. ["Node.js", "Express", "React", "SQLite"])
- runtime_type: one of "service", "cli", "library", "static", "other"
- file_count: approximate number of source files (exclude node_modules, .git, dist)
- test_coverage: "comprehensive", "partial", "minimal", "none"
- entry_points: array of main entry files (e.g. ["src/index.ts", "server/index.js"])
- dependencies: { production: N, dev: N }
- issues: array of { severity: "high"|"medium"|"low", issue: "description" }
- suggested_actions: array of recommended improvements

Return ONLY valid JSON matching this structure. No markdown, no explanation.`

  try {
    const { stdout } = await execAsync(
      `claude -p ${JSON.stringify(scanPrompt)} --allowedTools "Read,Bash(find *),Bash(cat *),Bash(wc *),Bash(head *),Bash(grep *)" --output-format json`,
      { cwd: dirPath, maxBuffer: 10 * 1024 * 1024 }
    )

    // Parse the JSON response — Claude Code may wrap it in markdown blocks
    let json = stdout.trim()
    // Strip markdown code fences if present
    if (json.startsWith('```')) {
      json = json.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '')
    }

    const assessment = JSON.parse(json)
    const result = {
      tech_stack: assessment.tech_stack || [],
      runtime_type: assessment.runtime_type || 'other',
      file_count: assessment.file_count || 0,
      test_coverage: assessment.test_coverage || 'none',
      entry_points: assessment.entry_points || [],
      dependencies: assessment.dependencies || { production: 0, dev: 0 },
      issues: assessment.issues || [],
      suggested_actions: assessment.suggested_actions || [],
    }

    // If Claude Code returned sparse results, augment with basic scan
    if (result.tech_stack.length === 0 && result.file_count === 0) {
      console.log('[Import] Claude Code returned sparse results — augmenting with basic scan')
      const basic = await basicScan(dirPath)
      if (basic.tech_stack.length > 0) result.tech_stack = basic.tech_stack
      if (basic.file_count > 0) result.file_count = basic.file_count
      if (basic.runtime_type !== 'other') result.runtime_type = basic.runtime_type
      if (basic.entry_points.length > 0) result.entry_points = basic.entry_points
      if (basic.dependencies.production > 0) result.dependencies = basic.dependencies
      if (basic.issues.length > 0) result.issues = basic.issues
      if (basic.test_coverage !== 'none') result.test_coverage = basic.test_coverage
      if (basic._readmeExcerpt) result._readmeExcerpt = basic._readmeExcerpt
    }

    return result
  } catch (err) {
    // If Claude Code fails, do a basic filesystem scan
    console.warn(`[Import] Claude Code scan failed: ${err.message}. Falling back to basic scan.`)
    return basicScan(dirPath)
  }
}

/**
 * Basic filesystem scan — fallback when Claude Code isn't available.
 */
async function basicScan(dirPath) {
  const assessment = {
    tech_stack: [],
    runtime_type: 'other',
    file_count: 0,
    test_coverage: 'none',
    entry_points: [],
    dependencies: { production: 0, dev: 0 },
    issues: [],
    suggested_actions: [],
  }

  try {
    // Count files
    const { stdout: fileCount } = await execAsync(
      'find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | wc -l',
      { cwd: dirPath, timeout: 10_000 }
    )
    assessment.file_count = parseInt(fileCount.trim(), 10) || 0

    // Detect tech stack from package.json
    const pkgPath = join(dirPath, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'))
        const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
        assessment.dependencies.production = Object.keys(pkg.dependencies || {}).length
        assessment.dependencies.dev = Object.keys(pkg.devDependencies || {}).length

        if (allDeps.react) assessment.tech_stack.push('React')
        if (allDeps.vue) assessment.tech_stack.push('Vue')
        if (allDeps.svelte) assessment.tech_stack.push('Svelte')
        if (allDeps.express) assessment.tech_stack.push('Express')
        if (allDeps.fastify) assessment.tech_stack.push('Fastify')
        if (allDeps.typescript) assessment.tech_stack.push('TypeScript')
        if (allDeps['better-sqlite3'] || allDeps.sqlite3) assessment.tech_stack.push('SQLite')
        if (allDeps.prisma) assessment.tech_stack.push('Prisma')
        if (allDeps.next) assessment.tech_stack.push('Next.js')
        if (allDeps.vite) assessment.tech_stack.push('Vite')

        // Determine runtime type
        if (pkg.main || allDeps.express || allDeps.fastify || allDeps.koa) {
          assessment.runtime_type = 'service'
        } else if (pkg.bin) {
          assessment.runtime_type = 'cli'
        }
      } catch { /* malformed package.json */ }
    }

    // Detect tech stack from other project files
    if (existsSync(join(dirPath, 'Package.swift'))) {
      assessment.tech_stack.push('Swift')
      assessment.runtime_type = 'cli'
      try {
        const swift = readFileSync(join(dirPath, 'Package.swift'), 'utf-8')
        const depMatches = swift.match(/\.package\(/g)
        if (depMatches) assessment.dependencies.production = depMatches.length
        if (swift.includes('SwiftUI')) assessment.tech_stack.push('SwiftUI')
        if (swift.includes('Vapor')) { assessment.tech_stack.push('Vapor'); assessment.runtime_type = 'service' }
      } catch { /* */ }
    }
    if (existsSync(join(dirPath, 'Cargo.toml'))) {
      assessment.tech_stack.push('Rust')
      assessment.runtime_type = 'cli'
      try {
        const cargo = readFileSync(join(dirPath, 'Cargo.toml'), 'utf-8')
        const depSection = cargo.split('[dependencies]')[1]
        if (depSection) assessment.dependencies.production = (depSection.match(/^[a-z]/gm) || []).length
      } catch { /* */ }
    }
    if (existsSync(join(dirPath, 'go.mod'))) {
      assessment.tech_stack.push('Go')
      assessment.runtime_type = 'service'
      try {
        const gomod = readFileSync(join(dirPath, 'go.mod'), 'utf-8')
        const reqMatches = gomod.match(/require/g)
        if (reqMatches) assessment.dependencies.production = reqMatches.length
      } catch { /* */ }
    }
    if (existsSync(join(dirPath, 'requirements.txt')) || existsSync(join(dirPath, 'pyproject.toml')) || existsSync(join(dirPath, 'setup.py'))) {
      assessment.tech_stack.push('Python')
      if (existsSync(join(dirPath, 'requirements.txt'))) {
        try {
          const reqs = readFileSync(join(dirPath, 'requirements.txt'), 'utf-8').trim().split('\n').filter(l => l && !l.startsWith('#'))
          assessment.dependencies.production = reqs.length
          if (reqs.some(r => r.startsWith('django') || r.startsWith('Django'))) assessment.tech_stack.push('Django')
          if (reqs.some(r => r.startsWith('flask') || r.startsWith('Flask'))) assessment.tech_stack.push('Flask')
          if (reqs.some(r => r.startsWith('fastapi') || r.startsWith('FastAPI'))) assessment.tech_stack.push('FastAPI')
        } catch { /* */ }
      }
    }
    if (existsSync(join(dirPath, 'pom.xml')) || existsSync(join(dirPath, 'build.gradle')) || existsSync(join(dirPath, 'build.gradle.kts'))) {
      assessment.tech_stack.push('Java')
      assessment.runtime_type = 'service'
    }
    if (existsSync(join(dirPath, 'Gemfile'))) {
      assessment.tech_stack.push('Ruby')
      if (existsSync(join(dirPath, 'config/routes.rb'))) assessment.tech_stack.push('Rails')
    }
    if (existsSync(join(dirPath, 'composer.json'))) {
      assessment.tech_stack.push('PHP')
      try {
        const composer = JSON.parse(readFileSync(join(dirPath, 'composer.json'), 'utf-8'))
        if (composer.require?.['laravel/framework']) assessment.tech_stack.push('Laravel')
      } catch { /* */ }
    }

    // Detect entry points from common patterns
    const entryPatterns = [
      'src/index.ts', 'src/index.js', 'src/main.ts', 'src/main.tsx', 'src/main.js',
      'index.ts', 'index.js', 'main.ts', 'main.js', 'main.py', 'app.py',
      'server/index.js', 'server/index.ts', 'backend/index.js',
      'Sources/main.swift', 'cmd/main.go', 'main.go',
    ]
    for (const ep of entryPatterns) {
      if (existsSync(join(dirPath, ep))) assessment.entry_points.push(ep)
    }

    // Also look for README for description context
    if (existsSync(join(dirPath, 'README.md'))) {
      try {
        const readme = readFileSync(join(dirPath, 'README.md'), 'utf-8')
        // Extract first paragraph as a basic description hint
        const firstPara = readme.split('\n\n')[0]?.replace(/^#+\s*/, '').trim()
        if (firstPara && firstPara.length > 10) {
          assessment._readmeExcerpt = firstPara.slice(0, 300)
        }
      } catch { /* */ }
    }

    // Check for tests
    if (existsSync(join(dirPath, 'tests')) || existsSync(join(dirPath, 'test')) || existsSync(join(dirPath, '__tests__')) || existsSync(join(dirPath, 'Tests'))) {
      assessment.test_coverage = 'minimal'
    }

    // Check for common issues
    if (!existsSync(join(dirPath, '.gitignore'))) {
      assessment.issues.push({ severity: 'medium', issue: 'No .gitignore file' })
    }
    if (existsSync(join(dirPath, 'node_modules'))) {
      try {
        const { stdout: gitCheck } = await execAsync('git ls-files --error-unmatch node_modules 2>/dev/null || true', { cwd: dirPath, timeout: 5000 })
        if (gitCheck.trim()) {
          assessment.issues.push({ severity: 'high', issue: 'node_modules is tracked in git' })
        }
      } catch { /* not a git repo */ }
    }
  } catch (err) {
    console.warn(`[Import] Basic scan failed: ${err.message}`)
  }

  return assessment
}

// ─── Import Project ─────────────────────────────────────────────────────

/**
 * Import a project from a scanned directory.
 * Creates the project record, sets up git, generates docs.
 *
 * @param {object} params
 * @param {string} params.name - Project name
 * @param {string} params.localPath - Absolute path to the project directory
 * @param {string} [params.githubRepo] - GitHub repo slug (owner/repo)
 * @param {object} params.assessment - Scan assessment result
 * @param {string} [params.startStage='maintain'] - Which stage to start at
 * @returns {object} The created project
 */
export function importProject({ name, localPath, githubRepo, assessment, startStage = 'maintain' }) {
  const db = getDb()

  // Validate start stage
  const validStages = ['build', 'test', 'launch', 'maintain']
  if (!validStages.includes(startStage)) {
    throw new Error(`Invalid start stage: ${startStage}. Must be one of: ${validStages.join(', ')}`)
  }

  const id = randomUUID()
  const slug = ensureUniqueSlug(generateSlug(name))

  // Determine the project path (relative to workspace for DB storage)
  const workspaceProjects = join(homedir(), '.openclaw', 'workspace', 'projects')
  let dbPath
  let actualPath

  if (localPath.startsWith(workspaceProjects)) {
    // Already inside workspace/projects — just use it
    const relSlug = localPath.replace(workspaceProjects + '/', '')
    dbPath = `~/.openclaw/workspace/projects/${relSlug}`
    actualPath = localPath
  } else {
    // Outside workspace — create symlink
    const symlinkPath = join(workspaceProjects, slug)
    if (!existsSync(symlinkPath)) {
      symlinkSync(localPath, symlinkPath)
    }
    dbPath = `~/.openclaw/workspace/projects/${slug}`
    actualPath = localPath
  }

  // Normalise GitHub repo slug
  let repoSlug = githubRepo || null
  if (repoSlug && repoSlug.includes('github.com/')) {
    repoSlug = repoSlug.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  }

  // Detect default branch
  let defaultBranch = 'main'
  // We'll update this async after creation

  db.prepare(`
    INSERT INTO projects (id, name, slug, description, tech_stack, stage, status, path,
      github_repo, github_push_enabled, default_branch, build_engine,
      created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 'claude-code',
      datetime('now'), datetime('now'))
  `).run(
    id, name, slug,
    assessment._readmeExcerpt || `Imported project — ${assessment.tech_stack?.join(', ') || 'unknown stack'}`,
    JSON.stringify(assessment.tech_stack || []),
    startStage,
    dbPath,
    repoSlug,
    repoSlug ? 1 : 0,
    defaultBranch,
  )

  // Create virtual gate records for stages before the selected start stage
  const stageOrder = PROJECT_STAGES.map(s => s.key)
  const startIdx = stageOrder.indexOf(startStage)
  for (let i = 0; i < startIdx; i++) {
    const stage = stageOrder[i]
    const nextStage = stageOrder[i + 1]
    if (!nextStage) break
    db.prepare(`
      INSERT INTO audit_log (id, event_type, entity_type, entity_id, project_id, message, metadata_json, created_at)
      VALUES (?, 'GATE_APPROVED', 'project', ?, ?, ?, ?, datetime('now'))
    `).run(
      randomUUID(), id, id,
      `[Import] Virtual gate: ${stage} → ${nextStage}`,
      JSON.stringify({
        fromStage: stage,
        toStage: nextStage,
        virtual: true,
        importedAt: new Date().toISOString(),
      })
    )
  }

  // Ensure git repo exists
  if (!existsSync(join(actualPath, '.git'))) {
    try {
      
      execSync('git init', { cwd: actualPath, timeout: 5000 })
      execSync('git add -A', { cwd: actualPath, timeout: 10000 })
      execSync('git commit -m "[system] Initial import"', { cwd: actualPath, timeout: 10000 })
    } catch (err) {
      console.warn(`[Import] Git init failed: ${err.message}`)
    }
  }

  // Generate docs
  try {
    const docsDir = join(actualPath, 'docs')
    if (!existsSync(docsDir)) mkdirSync(docsDir, { recursive: true })

    // Architecture doc from assessment
    const archDir = join(docsDir, 'architecture')
    if (!existsSync(archDir)) mkdirSync(archDir, { recursive: true })
    writeFileSync(join(archDir, 'CURRENT.md'), formatArchitectureDoc(name, assessment))

    // Update INDEX.md
    updateProjectIndex(id)

    // Generate CLAUDE.md for Claude Code CLI
    const claudeMd = formatClaudeMd(name, assessment, actualPath)
    if (!existsSync(join(actualPath, 'CLAUDE.md'))) {
      writeFileSync(join(actualPath, 'CLAUDE.md'), claudeMd)
    }
  } catch (err) {
    console.warn(`[Import] Doc generation failed: ${err.message}`)
  }

  // Auto-create assessment and task plan tasks for the starting stage
  const assessmentTaskId = randomUUID()
  const taskPlanTaskId = randomUUID()
  
  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status,
      priority, task_type, sort_order, created_at, updated_at)
    VALUES (?, ?, 'engineering', 'Codebase Assessment', 
      'Analyse the existing codebase: architecture, patterns, dependencies, issues. Write findings to docs/architecture/CURRENT.md and update README if needed.',
      ?, 'queued', 'high', 'assessment', 0, datetime('now'), datetime('now'))
  `).run(assessmentTaskId, id, startStage)

  db.prepare(`
    INSERT INTO tasks (id, project_id, department_id, title, description, stage, status,
      priority, task_type, sort_order, created_at, updated_at)
    VALUES (?, ?, 'product', 'Create Task Plan',
      'Based on the codebase assessment, create a prioritised task plan for this project. Identify what needs building, fixing, testing, or improving.',
      ?, 'queued', 'high', 'feature', 1, datetime('now'), datetime('now'))
  `).run(taskPlanTaskId, id, startStage)

  return getDb().prepare('SELECT * FROM projects WHERE id = ?').get(id)
}

/**
 * Import from GitHub: clone + scan + create project.
 * Call scanCodebase separately (after cost confirmation).
 */
export async function importFromGithub({ repoUrl, name, assessment, startStage = 'maintain' }) {
  // Normalise slug
  let slug = repoUrl
  if (slug.includes('github.com/')) {
    slug = slug.replace(/.*github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  }
  const projectSlug = ensureUniqueSlug(generateSlug(slug.split('/').pop() || name))

  // Clone — skip if directory already exists (e.g. from scan-github pre-clone)
  const targetDir = join(homedir(), '.openclaw', 'workspace', 'projects', projectSlug)
  let localPath
  if (existsSync(targetDir)) {
    localPath = targetDir
  } else {
    localPath = await cloneRepo(repoUrl, projectSlug)
  }

  // Detect default branch
  const defaultBranch = await detectDefaultBranch(localPath)

  // Create project
  const project = importProject({
    name: name || slug.split('/').pop(),
    localPath,
    githubRepo: slug,
    assessment,
    startStage,
  })

  // Update default branch
  const db = getDb()
  db.prepare("UPDATE projects SET default_branch = ?, updated_at = datetime('now') WHERE id = ?")
    .run(defaultBranch, project.id)

  return { ...project, default_branch: defaultBranch }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function formatArchitectureDoc(name, assessment) {
  const lines = [`# Architecture — ${name}\n`]
  lines.push(`_Generated during import on ${new Date().toISOString().split('T')[0]}_\n`)

  if (assessment.tech_stack?.length) {
    lines.push('## Tech Stack')
    assessment.tech_stack.forEach(t => lines.push(`- ${t}`))
    lines.push('')
  }

  if (assessment.runtime_type) {
    lines.push(`## Runtime Type\n${assessment.runtime_type}\n`)
  }

  if (assessment.entry_points?.length) {
    lines.push('## Entry Points')
    assessment.entry_points.forEach(e => lines.push(`- \`${e}\``))
    lines.push('')
  }

  if (assessment.dependencies) {
    lines.push(`## Dependencies\n- Production: ${assessment.dependencies.production}\n- Dev: ${assessment.dependencies.dev}\n`)
  }

  if (assessment.issues?.length) {
    lines.push('## Known Issues')
    for (const issue of assessment.issues) {
      const icon = issue.severity === 'high' ? '🔴' : issue.severity === 'medium' ? '🟡' : '🟢'
      lines.push(`${icon} ${issue.issue}`)
    }
    lines.push('')
  }

  if (assessment.suggested_actions?.length) {
    lines.push('## Suggested Actions')
    assessment.suggested_actions.forEach(a => lines.push(`- ${a}`))
    lines.push('')
  }

  return lines.join('\n')
}

function formatClaudeMd(name, assessment, projectPath) {
  const lines = [`# ${name}\n`]
  lines.push('This project is managed by Project Studio.\n')

  if (assessment.tech_stack?.length) {
    lines.push(`## Tech Stack\n${assessment.tech_stack.join(', ')}\n`)
  }

  if (assessment.entry_points?.length) {
    lines.push('## Entry Points')
    assessment.entry_points.forEach(e => lines.push(`- \`${e}\``))
    lines.push('')
  }

  lines.push('## Conventions')
  lines.push('- Write tests for new features')
  lines.push('- Follow existing code style')
  lines.push('- Check docs/ for architecture decisions')
  lines.push('- Run tests before committing')
  lines.push('')

  return lines.join('\n')
}
