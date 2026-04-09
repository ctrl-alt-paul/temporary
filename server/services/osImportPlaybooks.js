/**
 * @module osImportPlaybooks
 * Seeds os_definitions with playbook module markdown from
 * docs/project-studio/playbooks/{department}/{module}.md.
 * Idempotent — re-runs detect content drift and append a new version.
 */
import fs from 'node:fs'
import path from 'node:path'
import { upsertDefinition, upsertBinding, tally } from './osImportUtils.js'

const PLAYBOOK_ROOT = path.resolve(
  process.cwd(),
  'docs', 'project-studio', 'playbooks'
)

const DEPARTMENTS = ['engineering', 'product', 'design', 'qa', 'ops', 'marketing']

/**
 * Scan the playbook directory and upsert one definition per markdown module.
 * Returns `{ summary, modules }`.
 */
export function importPlaybooks(rootDir = PLAYBOOK_ROOT) {
  const summary = {}
  const modules = []

  for (const department of DEPARTMENTS) {
    const deptDir = path.join(rootDir, department)
    if (!fs.existsSync(deptDir)) continue

    const files = fs.readdirSync(deptDir).filter(f => f.endsWith('.md'))
    for (const file of files) {
      const moduleName = file.replace(/\.md$/, '')
      const filePath = path.join(deptDir, file)
      const content = fs.readFileSync(filePath, 'utf8')
      const key = `${department}/${moduleName}`

      const { definition, action } = upsertDefinition({
        key,
        definition_type: 'playbook',
        title: titleFromKey(department, moduleName),
        owner_domain: department,
        content_body: content,
        content_format: 'markdown',
        metadata: { source_path: path.relative(process.cwd(), filePath) },
        status: 'published',
      })
      tally(summary, 'playbooks', action)
      modules.push({ key, action, definition_id: definition.id })

      seedPlaybookBindings(definition.id, department, moduleName, summary)
    }
  }

  return { summary, modules }
}

/**
 * Seed basic bindings reflecting orchestratorService.assemblePlaybook() rules:
 *  - common.md → always applied for the department
 *  - task-type modules → bound to a task_type
 *  - testing-static / testing-service → bound to runtime_type
 */
function seedPlaybookBindings(definitionId, department, moduleName, summary) {
  if (moduleName === 'common') {
    record(upsertBinding(definitionId, {
      binding_type: 'task_execution',
      department_id: department,
      priority: 10,
    }), summary)
    return
  }

  if (moduleName === 'testing-static' || moduleName === 'testing-service') {
    const runtime_type = moduleName === 'testing-static' ? 'static' : 'service'
    record(upsertBinding(definitionId, {
      binding_type: 'task_execution',
      department_id: department,
      runtime_type,
      priority: 5,
    }), summary)
    return
  }

  // task-type modules: feature/integration/launch/scaffolding/spec/wireframe/etc.
  record(upsertBinding(definitionId, {
    binding_type: 'task_execution',
    department_id: department,
    task_type: moduleName,
    priority: 5,
  }), summary)
}

function record(result, summary) {
  tally(summary, 'playbook_bindings', result.action)
}

function titleFromKey(department, moduleName) {
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ')
  return `${cap(department)} — ${cap(moduleName)}`
}
