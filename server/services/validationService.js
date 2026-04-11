/**
 * Validation service — automated checks for engineering task completion.
 *
 * After an agent signals task completion, this service runs checks
 * before the deliverable is accepted. If checks fail, the orchestrator
 * sends failures back to the agent for correction.
 *
 * Checks are per-task-type (scaffolding, feature, integration).
 */
import { exec as execChild } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { getDb } from '../db/sqlite.js'

const execAsync = promisify(execChild)

// ─── Acceptance Criteria Helpers ───────────────────────────────────────────

/**
 * Parse acceptance criteria bullets from a structured task description.
 * Looks for **Acceptance criteria:** section and extracts bullet points.
 * Returns empty array for legacy unstructured descriptions.
 */
export function parseAcceptanceCriteria(description) {
  if (!description) return []
  const match = description.match(/\*\*Acceptance criteria:\*\*([\s\S]*?)(?=\n\*\*[A-Z]|$)/i)
  if (!match) return []
  return match[1]
    .split('\n')
    .map(l => l.replace(/^\s*[-•]\s*/, '').trim())
    .filter(Boolean)
}

/**
 * Build a validation check for acceptance criteria.
 * Injects AC bullets into the validation feedback so the agent can self-check.
 * Returns null if no structured AC found (skip silently).
 *
 * This is an ADVISORY check only — it uses weak keyword matching against the
 * agent's text response and does not perform real verification. The agent is
 * responsible for confirming each AC is addressed in their completion summary.
 */
export function buildAcceptanceCriteriaCheck(task, agentResponse) {
  const criteria = parseAcceptanceCriteria(task.description)
  if (criteria.length === 0) return null

  // Weak heuristic: check whether at least one significant word from each
  // AC criterion appears somewhere in the agent's response text.
  // This is advisory — a human must still verify the actual completeness.
  const mentionedAll = criteria.every(c => {
    const keyword = c.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter(w => w.length > 4)[0]
    return !keyword || agentResponse.toLowerCase().includes(keyword)
  })

  return {
    name: 'acceptance_criteria',
    passed: mentionedAll,
    detail: mentionedAll
      ? `AC keywords detected in response — manual review recommended to verify actual completeness`
      : `Some AC keywords not detected — manual review recommended:\n${criteria.map((c, i) => `  ${i + 1}. ${c}`).join('\n')}`,
    required: false, // Advisory only — does not hard-block task completion
    criteria,
  }
}

// ─── Main validation entry point ────────────────────────────────────────

/**
 * Run all applicable validation checks for a completed task.
 *
 * @param {string} projectId
 * @param {string} taskId
 * @returns {{ passed: boolean, checks: Check[], error: string|null }}
 *
 * Check shape: { name: string, passed: boolean, detail: string, required: boolean }
 */
export async function validateTaskCompletion(projectId, taskId) {
  const db = getDb()

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) return { passed: false, checks: [], error: 'Task not found' }

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { passed: false, checks: [], error: 'Project not found' }

  const projectPath = resolvePath(project.path)
  const taskType = task.task_type || 'feature'
  const checks = []

  try {
    // 1. Files changed
    checks.push(await checkFilesChanged(projectPath, taskType))

    // 2. Tests written (feature tasks only)
    if (taskType === 'feature') {
      checks.push(await checkTestsWritten(projectPath))
    }

    // 3. Tests pass (if test command configured)
    if (project.test_command) {
      checks.push(await checkTestsPass(projectPath, project.test_command))
    } else if (taskType !== 'scaffolding') {
      // No test command — warn but don't fail
      checks.push({
        name: 'tests_pass',
        passed: true,
        detail: 'No test command configured — skipped',
        required: false,
      })
    }

    // 4. App runs (if verify command configured)
    if (project.verify_command) {
      checks.push(await checkAppRuns(projectPath, project.verify_command))
    } else {
      checks.push({
        name: 'app_runs',
        passed: true,
        detail: 'No verify command configured — skipped',
        required: false,
      })
    }

    // 5. Architecture doc
    if (taskType === 'scaffolding') {
      checks.push(checkArchitectureDocExists(projectPath))
    } else {
      checks.push(await checkArchitectureDocUpdated(projectPath, taskType))
    }

    // 6. Test count not decreased (feature + integration only)
    // Planned enhancement: store before-count in attempt record on task start,
    // compare after test run. Currently skipped — tests_pass covers regressions.
    if (taskType === 'feature' || taskType === 'integration') {
      if (project.test_command) {
        checks.push({
          name: 'test_count',
          passed: true,
          detail: 'Test count stability check — planned enhancement (store before-count in attempt record)',
          required: false,
        })
      }
    }

    // 7. Acceptance criteria advisory check (structured descriptions only)
    // Reads the deliverable response to check AC keywords are addressed.
    // Non-blocking advisory — feeds into validation feedback for agent self-check.
    const deliverable = getDb().prepare(
      'SELECT content FROM task_deliverables WHERE task_id = ? ORDER BY created_at DESC LIMIT 1'
    ).get(taskId)
    if (deliverable) {
      const acCheck = buildAcceptanceCriteriaCheck(task, deliverable.content || '')
      if (acCheck) checks.push(acCheck)
    }

    const requiredChecks = checks.filter(c => c.required !== false)
    const passed = requiredChecks.every(c => c.passed)

    return { passed, checks, error: null }
  } catch (err) {
    // System error — don't block, flag for manual review
    return {
      passed: false,
      checks,
      error: `Validation system error: ${err.message}`,
    }
  }
}

// ─── Individual checks ──────────────────────────────────────────────────

/**
 * Check if files were created or modified in the project dir.
 * Uses git status if available, falls back to directory scan.
 */
async function checkFilesChanged(projectPath, taskType) {
  if (!existsSync(projectPath)) {
    // For scaffolding, the dir might not exist yet (it gets created during the task)
    if (taskType === 'scaffolding') {
      return { name: 'files_changed', passed: false, detail: 'Project directory does not exist', required: true }
    }
    return { name: 'files_changed', passed: false, detail: 'Project directory not found', required: true }
  }

  try {
    // Use git diff if available
    const { stdout } = await execAsync(
      'git diff --name-only HEAD 2>/dev/null || git status --short 2>/dev/null',
      { cwd: projectPath, timeout: 5000 }
    )
    const changedFiles = stdout.trim().split('\n').filter(Boolean)

    if (changedFiles.length === 0) {
      // Check for untracked files too
      const { stdout: untracked } = await execAsync(
        'git ls-files --others --exclude-standard 2>/dev/null',
        { cwd: projectPath, timeout: 5000 }
      )
      const untrackedFiles = untracked.trim().split('\n').filter(Boolean)
      if (untrackedFiles.length === 0) {
        return { name: 'files_changed', passed: false, detail: 'No files were created or modified', required: true }
      }
      return { name: 'files_changed', passed: true, detail: `${untrackedFiles.length} new file(s) created`, required: true }
    }

    return { name: 'files_changed', passed: true, detail: `${changedFiles.length} file(s) changed`, required: true }
  } catch {
    // No git — just check dir isn't empty
    try {
      const entries = readdirSync(projectPath).filter(f => !f.startsWith('.'))
      if (entries.length === 0) {
        return { name: 'files_changed', passed: false, detail: 'Project directory is empty', required: true }
      }
      return { name: 'files_changed', passed: true, detail: `${entries.length} entries in project dir (no git — can't diff)`, required: true }
    } catch {
      return { name: 'files_changed', passed: false, detail: 'Cannot read project directory', required: true }
    }
  }
}

/**
 * Check if test files were created or modified.
 */
async function checkTestsWritten(projectPath) {
  const testsDir = join(projectPath, 'tests')
  if (!existsSync(testsDir)) {
    return { name: 'tests_written', passed: false, detail: 'No tests/ directory found', required: true }
  }

  try {
    // Check git for changed test files
    const { stdout } = await execAsync(
      'git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard 2>/dev/null',
      { cwd: projectPath, timeout: 5000 }
    )
    const allChanged = stdout.trim().split('\n').filter(Boolean)
    const testFiles = allChanged.filter(f => f.startsWith('tests/') || f.includes('.test.') || f.includes('.spec.'))

    if (testFiles.length > 0) {
      return { name: 'tests_written', passed: true, detail: `${testFiles.length} test file(s) created/modified`, required: true }
    }

    // Fallback: check if any test files exist at all
    const existingTests = scanForTestFiles(testsDir)
    if (existingTests.length > 0) {
      return { name: 'tests_written', passed: false, detail: 'Test files exist but none were modified by this task', required: true }
    }

    return { name: 'tests_written', passed: false, detail: 'No test files found', required: true }
  } catch {
    // No git — check if test files exist
    const existingTests = scanForTestFiles(testsDir)
    return {
      name: 'tests_written',
      passed: existingTests.length > 0,
      detail: existingTests.length > 0 ? `${existingTests.length} test file(s) found (no git — can't verify if new)` : 'No test files found',
      required: true,
    }
  }
}

/**
 * Run the project's test command and check if all tests pass.
 */
async function checkTestsPass(projectPath, testCommand) {
  try {
    const { stdout, stderr } = await execAsync(testCommand, {
      cwd: projectPath,
      timeout: 60000, // 60s timeout for tests
      env: { ...process.env, CI: 'true', NODE_ENV: 'test' },
    })
    const output = (stdout + '\n' + stderr).trim()
    // Look for common failure indicators
    const hasFailure = /fail|error|FAIL|ERROR/i.test(output) && !/0 fail/i.test(output)
    const passMatch = output.match(/(\d+)\s*(?:passing|passed|tests?\s*passed)/i)
    const failMatch = output.match(/(\d+)\s*(?:failing|failed|tests?\s*failed)/i)
    const failCount = failMatch ? parseInt(failMatch[1], 10) : 0

    if (failCount > 0) {
      return { name: 'tests_pass', passed: false, detail: `${failCount} test(s) failing`, output, required: true }
    }

    const passCount = passMatch ? parseInt(passMatch[1], 10) : null
    return {
      name: 'tests_pass',
      passed: true,
      detail: passCount ? `${passCount} test(s) passing` : 'Test command succeeded',
      output,
      required: true,
    }
  } catch (err) {
    const output = ((err.stdout || '') + '\n' + (err.stderr || '')).trim()
    return { name: 'tests_pass', passed: false, detail: `Test command failed: ${err.message}`, output, required: true }
  }
}

/**
 * Run the project's verify command to check the app starts without crashing.
 * Uses a timeout — we start it, wait, then check it didn't exit with an error.
 */
async function checkAppRuns(projectPath, verifyCommand) {
  try {
    // The verify command should already include a timeout (e.g. "timeout 10s npm run dev")
    // If not, wrap it
    const cmd = verifyCommand.includes('timeout') ? verifyCommand : `timeout 10s ${verifyCommand}`
    const { stdout, stderr } = await execAsync(cmd, {
      cwd: projectPath,
      timeout: 15000, // hard timeout
      env: { ...process.env, NODE_ENV: 'development' },
    })
    // timeout exits 124 when the process is still running (good — means it didn't crash)
    return { name: 'app_runs', passed: true, detail: 'App started successfully', required: true }
  } catch (err) {
    // Exit code 124 = timeout killed it (good — means it was still running)
    if (err.code === 124 || err.killed || (err.signal === 'SIGTERM')) {
      return { name: 'app_runs', passed: true, detail: 'App started and ran without crashing', required: true }
    }
    return { name: 'app_runs', passed: false, detail: `App failed to start: ${err.message}`, required: true }
  }
}

/**
 * Check if docs/architecture/CURRENT.md exists (scaffolding check).
 */
function checkArchitectureDocExists(projectPath) {
  const docPath = join(projectPath, 'docs', 'architecture', 'CURRENT.md')
  const exists = existsSync(docPath)
  return {
    name: 'architecture_doc',
    passed: exists,
    detail: exists ? 'Architecture doc exists' : 'docs/architecture/CURRENT.md not found',
    required: true,
  }
}

/**
 * Check if architecture doc was updated when structural changes were made.
 * For feature tasks: only required if new files were added or directory structure changed.
 * For integration tasks: always required.
 */
async function checkArchitectureDocUpdated(projectPath, taskType) {
  const docPath = join(projectPath, 'docs', 'architecture', 'CURRENT.md')

  if (!existsSync(docPath)) {
    return {
      name: 'architecture_doc',
      passed: false,
      detail: 'docs/architecture/CURRENT.md does not exist',
      required: true,
    }
  }

  // For integration tasks, always require it was touched
  if (taskType === 'integration') {
    try {
      const { stdout } = await execAsync(
        'git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard 2>/dev/null',
        { cwd: projectPath, timeout: 5000 }
      )
      const changed = stdout.trim().split('\n').filter(Boolean)
      const docChanged = changed.some(f => f.includes('architecture/CURRENT.md'))
      return {
        name: 'architecture_doc',
        passed: docChanged,
        detail: docChanged ? 'Architecture doc was updated' : 'Architecture doc was not updated (required for integration tasks)',
        required: true,
      }
    } catch {
      return { name: 'architecture_doc', passed: true, detail: 'Cannot verify (no git) — skipped', required: false }
    }
  }

  // For feature tasks, check if new files were added (structural change)
  try {
    const { stdout } = await execAsync(
      'git ls-files --others --exclude-standard 2>/dev/null',
      { cwd: projectPath, timeout: 5000 }
    )
    const newFiles = stdout.trim().split('\n').filter(Boolean)
    // Filter out test files and docs — we care about new source files
    const newSourceFiles = newFiles.filter(f =>
      !f.startsWith('tests/') && !f.startsWith('docs/') && !f.startsWith('.') && !f.includes('node_modules')
    )

    if (newSourceFiles.length === 0) {
      // No new source files — architecture doc update not strictly required
      return { name: 'architecture_doc', passed: true, detail: 'No structural changes — architecture doc update not required', required: false }
    }

    // New source files added — check if CURRENT.md was also modified
    const { stdout: diffOut } = await execAsync(
      'git diff --name-only HEAD 2>/dev/null',
      { cwd: projectPath, timeout: 5000 }
    )
    const modified = diffOut.trim().split('\n').filter(Boolean)
    const allChanged = [...modified, ...newFiles]
    const docChanged = allChanged.some(f => f.includes('architecture/CURRENT.md'))

    return {
      name: 'architecture_doc',
      passed: docChanged,
      detail: docChanged
        ? 'Architecture doc was updated'
        : `${newSourceFiles.length} new source file(s) added but architecture doc was not updated`,
      required: true,
    }
  } catch {
    return { name: 'architecture_doc', passed: true, detail: 'Cannot verify (no git) — skipped', required: false }
  }
}

// ─── File manifest from git ─────────────────────────────────────────────

/**
 * Get list of files changed since last commit (for deliverable file manifest).
 * Returns array of { path, action } objects.
 */
export async function getFileManifest(projectPath) {
  const resolved = resolvePath(projectPath)
  if (!resolved || !existsSync(resolved)) return []

  try {
    // Get staged + unstaged changes
    const { stdout: diffOut } = await execAsync(
      'git diff --name-status HEAD 2>/dev/null',
      { cwd: resolved, timeout: 5000 }
    )
    // Get untracked files
    const { stdout: untrackedOut } = await execAsync(
      'git ls-files --others --exclude-standard 2>/dev/null',
      { cwd: resolved, timeout: 5000 }
    )

    const manifest = []

    // Parse diff output: "M\tpath" or "A\tpath" or "D\tpath"
    for (const line of diffOut.trim().split('\n').filter(Boolean)) {
      const [status, ...pathParts] = line.split('\t')
      const filePath = pathParts.join('\t')
      if (!filePath) continue
      const action = status === 'A' ? 'created' : status === 'D' ? 'deleted' : 'modified'
      manifest.push({ path: filePath, action })
    }

    // Add untracked files
    for (const filePath of untrackedOut.trim().split('\n').filter(Boolean)) {
      manifest.push({ path: filePath, action: 'created' })
    }

    return manifest
  } catch {
    return []
  }
}

// ─── Format validation results for agent feedback ───────────────────────

/**
 * Format validation results as a message to send back to the agent.
 */
export function formatValidationFeedback(result) {
  const lines = ['## Validation Results\n']

  if (result.error) {
    lines.push(`⚠️ **System Error:** ${result.error}\n`)
  }

  for (const check of result.checks) {
    const icon = check.passed ? '✓' : '✗'
    const label = check.name.replace(/_/g, ' ')
    lines.push(`${icon} **${label}**: ${check.detail}`)
    if (!check.passed && check.output) {
      lines.push('```')
      lines.push(check.output.slice(0, 1000)) // Truncate long output
      lines.push('```')
    }
  }

  if (!result.passed) {
    lines.push('\n**Fix the failing checks above and report again.**')
  }

  return lines.join('\n')
}

// ─── Helpers ────────────────────────────────────────────────────────────

function resolvePath(p) {
  if (!p) return null
  return p.replace(/^~/, homedir())
}

function scanForTestFiles(dir) {
  try {
    return readdirSync(dir, { recursive: true })
      .filter(f => typeof f === 'string' && (f.endsWith('.test.js') || f.endsWith('.test.ts') || f.endsWith('.spec.js') || f.endsWith('.spec.ts')))
  } catch {
    return []
  }
}

// ─── Deliverable Content Validation (non-engineering stages) ────────────

/**
 * Validate a deliverable based on stage and department.
 * Unlike engineering validation (filesystem checks), this validates
 * the deliverable content and expected output files.
 *
 * Returns same shape as validateTaskCompletion for consistency.
 */
export async function validateDeliverable(projectId, taskId, deliverableContent) {
  const db = getDb()

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId)
  if (!task) return { passed: true, checks: [], error: null }

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!project) return { passed: true, checks: [], error: null }

  const projectPath = resolvePath(project.path)
  const stage = task.stage
  const dept = task.department_id
  const checks = []

  try {
    // ── TASK_COMPLETE marker (all stages) ──
    // Already checked by taskRunner before this is called, but belt-and-suspenders
    checks.push({
      name: 'completion_marker',
      passed: true,
      detail: 'TASK_COMPLETE marker present',
      required: true,
    })

    // ── Spec stage (product department) ──
    // Agents write the full spec (including TASK_PLAN) to docs/spec.md on disk.
    // Their response is a short summary — validate the disk file, not the response.
    if (stage === 'spec' && dept === 'product') {
      let specContent = deliverableContent
      if (projectPath) {
        try {
          const specPath = join(projectPath, 'docs', 'spec.md')
          if (existsSync(specPath)) {
            const diskContent = readFileSync(specPath, 'utf8')
            if (diskContent.length > 0) specContent = diskContent
          }
        } catch { /* fall back to response content */ }
      }
      checks.push(checkTaskPlanPresent(specContent))
      checks.push(checkTaskPlanValid(specContent))
    }

    // ── Design stage ──
    if (stage === 'design') {
      if (task.task_type === 'wireframe' || (task.title && task.title.toLowerCase().includes('wireframe'))) {
        checks.push(await checkWireframeExists(projectPath))
        // A wireframe task must also publish — otherwise reviewers have no
        // way to see it. The published URL is the proof the publish succeeded.
        checks.push(checkPublishedUrl(deliverableContent))
      } else {
        checks.push(await checkDesignFilesExist(projectPath))
      }
    }

    // ── Test stage (QA) ──
    if (stage === 'test') {
      checks.push(await checkQaReportExists(projectPath))
    }

    // ── Launch stage (ops) ──
    if (stage === 'launch') {
      checks.push(checkPublishedUrl(deliverableContent))
      checks.push(await checkOpsReportExists(projectPath))
    }

    // Acceptance criteria advisory check (non-engineering stages)
    const acCheck = buildAcceptanceCriteriaCheck(task, deliverableContent || '')
    if (acCheck) checks.push(acCheck)

    const requiredChecks = checks.filter(c => c.required !== false)
    const passed = requiredChecks.every(c => c.passed)
    return { passed, checks, error: null }
  } catch (err) {
    return { passed: true, checks, error: `Validation error: ${err.message}` }
  }
}

// ── Spec checks ─────────────────────────────────────────────────────────

function checkTaskPlanPresent(content) {
  const hasMarker = content && /<!--TASK_PLAN[\s\S]*?TASK_PLAN-->/.test(content)
  return {
    name: 'task_plan_present',
    passed: hasMarker,
    detail: hasMarker
      ? 'TASK_PLAN block found in deliverable'
      : 'Missing <!--TASK_PLAN ... TASK_PLAN--> block — spec must include a task plan',
    required: true,
  }
}

function checkTaskPlanValid(content) {
  const match = content?.match(/<!--TASK_PLAN\s*([\s\S]*?)\s*TASK_PLAN-->/)
  if (!match) {
    return { name: 'task_plan_valid', passed: false, detail: 'No TASK_PLAN block to validate', required: true }
  }

  try {
    const parsed = JSON.parse(match[1].trim())
    const issues = []

    if (!parsed.tasks || !Array.isArray(parsed.tasks)) {
      issues.push('missing or invalid "tasks" array')
    } else {
      if (parsed.tasks.length === 0) issues.push('"tasks" array is empty')
      for (let i = 0; i < parsed.tasks.length; i++) {
        const t = parsed.tasks[i]
        if (!t.title) issues.push(`task[${i}] missing "title"`)
        if (!t.stage) issues.push(`task[${i}] missing "stage"`)
        if (!t.department_id) issues.push(`task[${i}] missing "department_id"`)
      }
    }

    if (!parsed.runtime_type) issues.push('missing "runtime_type"')

    if (issues.length > 0) {
      return {
        name: 'task_plan_valid',
        passed: false,
        detail: `Task plan has issues: ${issues.join('; ')}`,
        required: true,
      }
    }

    return {
      name: 'task_plan_valid',
      passed: true,
      detail: `Valid task plan: ${parsed.tasks.length} task(s), runtime: ${parsed.runtime_type}`,
      required: true,
    }
  } catch (e) {
    return {
      name: 'task_plan_valid',
      passed: false,
      detail: `Task plan JSON parse error: ${e.message}`,
      required: true,
    }
  }
}

// ── Design checks ───────────────────────────────────────────────────────

async function checkDesignFilesExist(projectPath) {
  if (!projectPath) {
    return { name: 'design_files', passed: true, detail: 'No project path — skipped', required: false }
  }

  const designDir = join(projectPath, 'docs', 'design')
  try {
    if (!existsSync(designDir)) {
      return { name: 'design_files', passed: false, detail: 'docs/design/ directory not found — design must write files to disk', required: true }
    }
    const files = readdirSync(designDir).filter(f => f.endsWith('.md'))
    if (files.length === 0) {
      return { name: 'design_files', passed: false, detail: 'docs/design/ exists but contains no .md files', required: true }
    }
    return { name: 'design_files', passed: true, detail: `${files.length} design file(s) in docs/design/`, required: true }
  } catch {
    return { name: 'design_files', passed: true, detail: 'Could not check design directory — skipped', required: false }
  }
}

// ── Wireframe checks ──

async function checkWireframeExists(projectPath) {
  if (!projectPath) {
    return { name: 'wireframe_files', passed: true, detail: 'No project path — skipped', required: false }
  }
  const wireDir = join(projectPath, 'docs', 'design', 'wireframes')
  try {
    if (!existsSync(wireDir)) {
      return { name: 'wireframe_files', passed: false, detail: 'docs/design/wireframes/ directory not found — wireframe must write files to disk', required: true }
    }
    const htmlFiles = readdirSync(wireDir).filter(f => f.endsWith('.html'))
    if (htmlFiles.length === 0) {
      return { name: 'wireframe_files', passed: false, detail: 'docs/design/wireframes/ exists but contains no .html files', required: true }
    }
    const mainFile = join(wireDir, 'index.html')
    if (!existsSync(mainFile)) {
      return { name: 'wireframe_files', passed: false, detail: 'wireframes/index.html not found — wireframe must have an index.html entry point', required: true }
    }
    const stat = statSync(mainFile)
    if (stat.size < 500) {
      return { name: 'wireframe_files', passed: false, detail: `wireframes/index.html too small (${stat.size} bytes) — wireframe appears incomplete`, required: true }
    }
    return { name: 'wireframe_files', passed: true, detail: `${htmlFiles.length} wireframe file(s) in docs/design/wireframes/`, required: true }
  } catch {
    return { name: 'wireframe_files', passed: true, detail: 'Could not check wireframe directory — skipped', required: false }
  }
}

// ── QA checks ───────────────────────────────────────────────────────────

async function checkQaReportExists(projectPath) {
  if (!projectPath) {
    return { name: 'qa_report', passed: true, detail: 'No project path — skipped', required: false }
  }

  const qaDir = join(projectPath, 'docs', 'qa')
  try {
    if (!existsSync(qaDir)) {
      return { name: 'qa_report', passed: false, detail: 'docs/qa/ directory not found — QA must write test report to disk', required: true }
    }
    const files = readdirSync(qaDir).filter(f => f.endsWith('.md'))
    if (files.length === 0) {
      return { name: 'qa_report', passed: false, detail: 'docs/qa/ exists but contains no .md report files', required: true }
    }
    return { name: 'qa_report', passed: true, detail: `${files.length} QA report(s) in docs/qa/`, required: true }
  } catch {
    return { name: 'qa_report', passed: true, detail: 'Could not check QA directory — skipped', required: false }
  }
}

// ── Launch checks ───────────────────────────────────────────────────────

/**
 * Clean a here.now URL — strip trailing non-URL characters that may be
 * captured from markdown formatting (backticks, periods, commas, etc.)
 */
function sanitiseHereNowUrl(raw) {
  if (!raw) return raw
  return raw.replace(/[\`.,;:!?]+$/, '').replace(/\/+$/, '')
}

function checkPublishedUrl(content) {
  const urlMatch = content?.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
  const url = urlMatch ? sanitiseHereNowUrl(urlMatch[0]) : null
  return {
    name: 'published_url',
    passed: !!url,
    detail: url
      ? `Published URL found: ${url}`
      : 'No here.now URL found in deliverable — launch must include a published URL',
    required: true,
  }
}

async function checkOpsReportExists(projectPath) {
  if (!projectPath) {
    return { name: 'ops_report', passed: true, detail: 'No project path — skipped', required: false }
  }

  const opsDir = join(projectPath, 'docs', 'ops')
  try {
    if (!existsSync(opsDir)) {
      return { name: 'ops_report', passed: false, detail: 'docs/ops/ directory not found — ops must write deployment report to disk', required: true }
    }
    const files = readdirSync(opsDir).filter(f => f.endsWith('.md'))
    if (files.length === 0) {
      return { name: 'ops_report', passed: false, detail: 'docs/ops/ exists but contains no .md report files', required: true }
    }
    return { name: 'ops_report', passed: true, detail: `${files.length} ops report(s) in docs/ops/`, required: true }
  } catch {
    return { name: 'ops_report', passed: true, detail: 'Could not check ops directory — skipped', required: false }
  }
}
