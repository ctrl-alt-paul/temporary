/**
 * Playbook assembly — reads modular playbook files from disk for a given
 * department + task type + runtime, joins the matching modules into the
 * prompt-ready playbook text.
 *
 * Extracted from orchestratorService.js as part of M2 refactor (2026-04-20).
 * @module server/services/orchestrator/playbook
 */
import { readFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
export const PLAYBOOKS_DIR = join(__dirname, '..', '..', '..', 'docs', 'project-studio', 'playbooks')

// Module file cache (playbook files don't change between tasks)
const _moduleCache = new Map()
function readModule(path) {
  if (_moduleCache.has(path)) return _moduleCache.get(path)
  try {
    const content = readFileSync(path, 'utf8')
    _moduleCache.set(path, content)
    return content
  } catch { return null }
}

/**
 * Assemble a task-specific playbook from modules.
 * department: 'engineering' | 'product' | 'design' | 'qa' | 'ops' | 'marketing'
 * taskType: 'scaffolding' | 'feature' | 'integration' | 'launch' | null
 * runtimeType: 'static' | 'service' | 'node' | 'python' | 'none' | null
 */
export function assemblePlaybook(department, taskType, runtimeType) {
  const dirPath = join(PLAYBOOKS_DIR, department)

  // If directory exists, use modular playbooks
  if (existsSync(dirPath)) {
    const modules = []

    // Always include common
    const common = readModule(join(dirPath, 'common.md'))
    if (common) modules.push(common)

    // Department-specific module selection
    if (department === 'engineering') {
      // Task type module
      const typeMap = { scaffolding: 'scaffolding.md', feature: 'feature.md', integration: 'integration.md', launch: 'launch.md', assessment: 'assessment.md', readme: 'readme.md' }
      const typeFile = typeMap[taskType] || 'feature.md'
      const typeModule = readModule(join(dirPath, typeFile))
      if (typeModule) modules.push(typeModule)

      // Runtime testing module (skip for assessment/readme — they don't produce code)
      if (taskType !== 'assessment' && taskType !== 'readme') {
        const rt = (runtimeType === 'service' || runtimeType === 'node' || runtimeType === 'python') ? 'testing-service.md' : 'testing-static.md'
        const testModule = readModule(join(dirPath, rt))
        if (testModule) modules.push(testModule)
      }
    } else if (department === 'product') {
      const spec = readModule(join(dirPath, 'spec.md'))
      if (spec) modules.push(spec)
      const sizing = readModule(join(dirPath, 'task-sizing.md'))
      if (sizing) modules.push(sizing)
    } else if (department === 'design') {
      if (taskType === 'wireframe') {
        const wf = readModule(join(dirPath, 'wireframe.md'))
        if (wf) modules.push(wf)
      } else {
        const vs = readModule(join(dirPath, 'visual-system.md'))
        if (vs) modules.push(vs)
      }
    } else if (department === 'qa') {
      const tr = readModule(join(dirPath, 'test-report.md'))
      if (tr) modules.push(tr)
    } else if (department === 'ops') {
      const deploy = readModule(join(dirPath, 'deploy.md'))
      if (deploy) modules.push(deploy)
    } else if (department === 'marketing') {
      const lc = readModule(join(dirPath, 'launch-copy.md'))
      if (lc) modules.push(lc)
    }

    return modules.length > 0 ? modules.join('\n\n') : null
  }

  // Fallback: read single-file playbook (backwards compatibility)
  const singleFile = join(PLAYBOOKS_DIR, `${department}.md`)
  if (existsSync(singleFile)) return readFileSync(singleFile, 'utf8')
  return null
}

/** Legacy wrapper for API compatibility. */
export function getPlaybook(departmentId) {
  return assemblePlaybook(departmentId, null, null)
}

export function listPlaybooks() {
  const depts = ['product', 'design', 'engineering', 'qa', 'ops', 'marketing']
  return depts.map(id => ({
    id,
    exists: existsSync(join(PLAYBOOKS_DIR, id)) || existsSync(join(PLAYBOOKS_DIR, `${id}.md`)),
    path: join(PLAYBOOKS_DIR, id),
  }))
}
