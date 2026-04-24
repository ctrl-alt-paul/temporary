// Deliverable validation checks for non-engineering stages (spec, design, QA, launch).
// Called by validateDeliverable() in validationService.js.
import { readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

// ── Spec checks ─────────────────────────────────────────────────────────

export function checkTaskPlanPresent(content) {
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

export function checkTaskPlanValid(content) {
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
      return { name: 'task_plan_valid', passed: false, detail: `Task plan has issues: ${issues.join('; ')}`, required: true }
    }

    return {
      name: 'task_plan_valid',
      passed: true,
      detail: `Valid task plan: ${parsed.tasks.length} task(s), runtime: ${parsed.runtime_type}`,
      required: true,
    }
  } catch (e) {
    return { name: 'task_plan_valid', passed: false, detail: `Task plan JSON parse error: ${e.message}`, required: true }
  }
}

// ── Design checks ───────────────────────────────────────────────────────

export async function checkDesignFilesExist(projectPath) {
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

export async function checkWireframeExists(projectPath) {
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

export async function checkQaReportExists(projectPath) {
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

// ── Launch checks ────────────────────────────────────────────────────────

/**
 * Strip trailing non-URL characters from a here.now URL captured from markdown
 * (backticks, periods, commas, etc. that may trail after the URL).
 */
function sanitiseHereNowUrl(raw) {
  if (!raw) return raw
  return raw.replace(/[`.,;:!?]+$/, '').replace(/\/+$/, '')
}

export function checkPublishedUrl(content) {
  const urlMatch = content?.match(/https?:\/\/[\w-]+\.here\.now\/[^\s)"]*/)
  const url = urlMatch ? sanitiseHereNowUrl(urlMatch[0]) : null
  return {
    name: 'published_url',
    passed: !!url,
    detail: url
      ? `Published URL found: ${url}`
      : 'No here.now URL found in deliverable. Call the `publish_static_site` toolbelt tool to publish; it returns the URL. Include it in your response as **Wireframe:** https://xxx.here.now/',
    required: true,
  }
}

export async function checkOpsReportExists(projectPath) {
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
