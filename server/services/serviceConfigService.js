/**
 * Service configuration service for Project Studio.
 * Auto-creates systemd unit files and runtime_config for service projects.
 * Does NOT auto-start services — engineering agents do that during testing.
 * Does NOT configure nginx — requires sudo, handled by ops or manually.
 */
import { getDb } from '../db/sqlite.js'
import { existsSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { execSync } from 'child_process'
import { allocatePort, allocatePorts } from './portService.js'
import { resolveProjectPath } from './projectService.js'

const SYSTEMD_USER_DIR = join(homedir(), '.config', 'systemd', 'user')
const NODE_BIN = '/home/linuxbrew/.linuxbrew/bin'

/**
 * Generate a systemd unit file content for a dev service.
 */
function generateUnitFile(serviceName, workDir, startCommand, port, envVars = {}) {
  const env = {
    PORT: String(port),
    NODE_ENV: 'development',
    PATH: `${NODE_BIN}:/usr/local/bin:/usr/bin:/bin`,
    ...envVars,
  }

  const envLines = Object.entries(env)
    .map(([k, v]) => `Environment="${k}=${v}"`)
    .join('\n')

  return `[Unit]
Description=Project Studio Dev: ${serviceName}
After=network.target

[Service]
Type=simple
WorkingDirectory=${workDir}
ExecStart=${NODE_BIN}/npm run dev
${envLines}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`
}

/**
 * Write a systemd unit file to disk and reload daemon.
 * Returns { created: boolean, path: string }
 */
function writeSystemdUnit(serviceName, unitContent) {
  if (!existsSync(SYSTEMD_USER_DIR)) {
    mkdirSync(SYSTEMD_USER_DIR, { recursive: true })
  }

  const unitPath = join(SYSTEMD_USER_DIR, `${serviceName}.service`)
  const alreadyExists = existsSync(unitPath)

  writeFileSync(unitPath, unitContent)

  // Reload systemd to pick up new/changed unit
  try {
    execSync('systemctl --user daemon-reload', { timeout: 10000 })
  } catch (e) {
    console.error(`[ServiceConfig] daemon-reload failed: ${e.message}`)
  }

  return { created: !alreadyExists, path: unitPath }
}

/**
 * Configure services for a project based on its task plan.
 *
 * Called from createTasksFromPlan after runtime_type is set.
 *
 * @param {string} projectId
 * @param {object} taskPlan - parsed task plan with runtime_type and optional services[]
 * @returns {object} { configured: boolean, runtime_config: object|null, warnings: string[] }
 */
export function configureProjectServices(projectId, taskPlan) {
  const db = getDb()
  const warnings = []

  const runtimeType = taskPlan.runtime_type || 'none'

  // Static or none — no services needed
  if (runtimeType === 'static' || runtimeType === 'none') {
    return { configured: false, runtime_config: null, warnings }
  }

  const project = db.prepare('SELECT slug, path FROM projects WHERE id = ?').get(projectId)
  if (!project) {
    warnings.push('Project not found — cannot configure services')
    return { configured: false, runtime_config: null, warnings }
  }

  const projectPath = resolveProjectPath(project.path)
  if (!projectPath) {
    warnings.push('Project has no path — cannot configure services')
    return { configured: false, runtime_config: null, warnings }
  }

  const slug = project.slug
  const planServices = taskPlan.services || []
  const services = []

  if (planServices.length === 0) {
    // Single-service project — create one service with slug name
    const serviceName = `${slug}-dev`
    const port = allocatePort()

    const unitContent = generateUnitFile(serviceName, projectPath, 'npm run dev', port)
    const unitResult = writeSystemdUnit(serviceName, unitContent)

    services.push({
      name: serviceName,
      port,
      directory: '.',
      startCommand: 'npm run dev',
      systemdCreated: true,
      systemdPath: unitResult.path,
      nginxConfigured: false,
    })

    // Update legacy columns for backwards compat
    db.prepare("UPDATE projects SET service_name = ?, port = ?, updated_at = datetime('now') WHERE id = ?")
      .run(serviceName, port, projectId)

  } else {
    // Multi-service project — create a service per entry
    const ports = allocatePorts(planServices.length)

    for (let i = 0; i < planServices.length; i++) {
      const svc = planServices[i]
      const svcName = `${slug}-${svc.name}-dev`
      const port = ports[i]
      const workDir = svc.directory ? join(projectPath, svc.directory) : projectPath
      const startCmd = svc.startCommand || 'npm run dev'

      const unitContent = generateUnitFile(svcName, workDir, startCmd, port)
      const unitResult = writeSystemdUnit(svcName, unitContent)

      services.push({
        name: svcName,
        port,
        directory: svc.directory || '.',
        startCommand: startCmd,
        systemdCreated: true,
        systemdPath: unitResult.path,
        nginxConfigured: false,
      })
    }

    // Set legacy columns to the first service (primary)
    db.prepare("UPDATE projects SET service_name = ?, port = ?, updated_at = datetime('now') WHERE id = ?")
      .run(services[0].name, services[0].port, projectId)
  }

  // Store runtime_config JSON
  const runtimeConfig = { services }
  db.prepare("UPDATE projects SET runtime_config = ?, updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(runtimeConfig), projectId)

  // nginx requires sudo — flag as not configured, ops or manual setup handles it
  warnings.push('nginx proxy not auto-configured (requires sudo). Configure manually or via ops task.')

  return { configured: true, runtime_config: runtimeConfig, warnings }
}

/**
 * Build testing instructions for a task based on the project's runtime_config.
 * Injected into both engineering and standard prompts.
 *
 * @param {object} project - project row with runtime_config, runtime_type, id
 * @param {object} task - task row (unused for now, reserved for target_services filtering)
 * @returns {string|null} - testing instructions to inject, or null for static/none
 */
export function buildTestingInstructions(project, task) {
  const runtimeType = project.runtime_type || project.project_runtime_type || 'static'

  if (runtimeType === 'static' || runtimeType === 'none') {
    // Static projects: preview URL instructions
    return `## Testing Instructions (Static Project)

Test your changes using the preview endpoint:
- **Preview URL:** \`http://127.0.0.1:9091/preview/${project.id || project.project_id}/\`
- Verify files exist and are accessible via preview
- Do NOT start any HTTP server`
  }

  // Service project: generate per-service instructions
  let config = null
  const rawConfig = project.runtime_config
  if (rawConfig) {
    try {
      config = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig
    } catch { /* malformed */ }
  }

  if (!config?.services?.length) {
    // No runtime_config but runtime is service — fallback to legacy columns
    const svcName = project.service_name
    const port = project.port
    if (svcName && port) {
      return `## Testing Instructions (Service Project)

**Service:** \`${svcName}\` on port **${port}**

\`\`\`bash
# Start
systemctl --user start ${svcName}
systemctl --user is-active ${svcName}  # must return 'active'
sleep 3

# Test
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${port}/

# Logs
journalctl --user -u ${svcName} --no-pager -n 20

# Stop when done
systemctl --user stop ${svcName}
\`\`\`

Do NOT start the app manually. Do NOT create systemd files.`
    }
    return null
  }

  // Multi-service instructions
  const lines = ['## Testing Instructions (Service Project)\n']

  for (const svc of config.services) {
    lines.push(`### ${svc.name} (port ${svc.port})`)
    if (svc.directory && svc.directory !== '.') {
      lines.push(`Directory: \`${svc.directory}/\``)
    }
    lines.push('```bash')
    lines.push(`# Start`)
    lines.push(`systemctl --user start ${svc.name}`)
    lines.push(`systemctl --user is-active ${svc.name}  # must return 'active'`)
    lines.push(`sleep 3`)
    lines.push(``)
    lines.push(`# Test`)
    lines.push(`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${svc.port}/`)
    lines.push(``)
    lines.push(`# Logs`)
    lines.push(`journalctl --user -u ${svc.name} --no-pager -n 20`)
    lines.push(``)
    lines.push(`# Stop when done`)
    lines.push(`systemctl --user stop ${svc.name}`)
    lines.push('```')
    lines.push('')
  }

  lines.push('Do NOT start services manually. Do NOT create systemd files. Do NOT allocate ports.')

  return lines.join('\n')
}
