// System job execution — runs shell commands from the allowlist via execFile.
// Called by scheduler/dispatch.js for job.type === 'system'. killSystemProcess
// is exposed so scheduler/lifecycle.js stopJob() can terminate running steps.

import { execFile as execFileCb } from 'node:child_process'

/** Allowlisted commands for system jobs — keys are logical names, values are absolute binary paths. */
const SYSTEM_COMMAND_ALLOWLIST = {
  qmd: '/home/paul/.npm-global/bin/qmd',
  echo: '/usr/bin/echo',
  date: '/usr/bin/date',
  uptime: '/usr/bin/uptime',
}

/** Default environment for system job child processes (QMD needs XDG paths to find the right index). */
const SYSTEM_JOB_ENV = {
  ...process.env,
  XDG_CONFIG_HOME: '/home/paul/.openclaw/agents/main/qmd/xdg-config',
  XDG_CACHE_HOME: '/home/paul/.openclaw/agents/main/qmd/xdg-cache',
  PATH: '/home/paul/.npm-global/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin:/bin',
}

/** Track running system job child processes for stopJob cancellation */
const runningSystemProcesses = new Map()

/**
 * Run a multi-step system job. Each step is an entry in config.steps with
 * { argv: [cmd, ...args], timeoutMs?, cwd?, env? }. Throws on non-zero exit.
 */
export async function dispatchSystem(job) {
  const config = job.config_json
    ? (typeof job.config_json === 'string' ? JSON.parse(job.config_json) : job.config_json)
    : {}
  const steps = config.steps || []
  const results = []

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const cmdName = step.argv[0]
    const binaryPath = SYSTEM_COMMAND_ALLOWLIST[cmdName]
    if (!binaryPath) {
      throw new Error(`Command "${cmdName}" is not in the system job allowlist`)
    }

    const args = step.argv.slice(1)
    const timeoutMs = step.timeoutMs || 900_000 // 15 min default
    const cwd = step.cwd || process.cwd()

    console.log(`[Scheduler] System job "${job.title}" step ${i + 1}/${steps.length}: ${cmdName} ${args.join(' ')}`)

    const stepResult = await runSystemStep(job.id, binaryPath, args, {
      timeoutMs,
      cwd,
      env: { ...SYSTEM_JOB_ENV, ...(step.env || {}) },
    })
    results.push({ step: i, command: cmdName, args, ...stepResult })

    if (stepResult.exitCode !== 0) {
      throw new Error(`Step ${i + 1} (${cmdName}) failed with exit code ${stepResult.exitCode}: ${stepResult.stderr.slice(0, 500)}`)
    }
  }

  const summary = results.map(r => {
    const out = r.stdout?.trim().split('\n').pop() || ''
    const snippet = out.length > 80 ? out.slice(0, 77) + '...' : out
    return snippet ? `${r.command}: ${snippet}` : `${r.command}: exit ${r.exitCode}`
  }).join(' | ')
  return { summary: summary.slice(0, 500), output_json: { steps: results } }
}

/** Execute a single system step via execFile. Returns { stdout, stderr, exitCode, durationSec }. */
function runSystemStep(jobId, binaryPath, args, opts) {
  return new Promise((resolve) => {
    const startTime = Date.now()
    const child = execFileCb(binaryPath, args, {
      timeout: opts.timeoutMs,
      cwd: opts.cwd,
      env: opts.env,
      maxBuffer: 10 * 1024 * 1024, // 10 MB
    }, (err, stdout, stderr) => {
      runningSystemProcesses.delete(jobId)
      const durationSec = Math.round((Date.now() - startTime) / 1000)
      if (err) {
        resolve({
          stdout: stdout || '',
          stderr: stderr || err.message,
          exitCode: err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 1 : (err.code ?? 1),
          durationSec,
        })
      } else {
        resolve({ stdout: stdout || '', stderr: stderr || '', exitCode: 0, durationSec })
      }
    })
    runningSystemProcesses.set(jobId, child)
  })
}

/** Kill a running system job child process (SIGTERM, then SIGKILL after 5s grace). */
export function killSystemProcess(jobId) {
  const child = runningSystemProcesses.get(jobId)
  if (!child) return
  console.log(`[Scheduler] Killing system process for job ${jobId}`)
  child.kill('SIGTERM')
  setTimeout(() => {
    try { child.kill('SIGKILL') } catch { /* already dead */ }
  }, 5000)
  runningSystemProcesses.delete(jobId)
}
