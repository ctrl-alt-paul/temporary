/**
 * Port allocation service for Project Studio.
 * Manages port assignment for service projects to avoid conflicts.
 */
import { getDb } from '../db/sqlite.js'

// Reserved ports — never allocate these
const RESERVED_PORTS = new Set([
  9090,   // Project Studio UI
  9091,   // Project Studio backend
  18789,  // OpenClaw Gateway
])

// Starting port for auto-allocation
const PORT_RANGE_START = 9100
const PORT_RANGE_END = 9999

/**
 * Get all ports currently in use by projects.
 * Reads from both the legacy `port` column and `runtime_config` services.
 */
function getUsedPorts() {
  const db = getDb()
  const used = new Set()

  // Read all ports from projects — handles both legacy port column and runtime_config
  let rows = []
  try {
    rows = db.prepare('SELECT port, runtime_config FROM projects WHERE port IS NOT NULL OR runtime_config IS NOT NULL').all()
  } catch {
    // runtime_config column may not exist yet (pre-migration) — fall back to port only
    try {
      rows = db.prepare('SELECT port, NULL as runtime_config FROM projects WHERE port IS NOT NULL').all()
    } catch { /* table may not exist at all */ }
  }
  for (const row of rows) {
    if (row.port) used.add(row.port)
    if (row.runtime_config) {
      try {
        const config = JSON.parse(row.runtime_config)
        if (config?.services) {
          for (const svc of config.services) {
            if (svc.port) used.add(svc.port)
          }
        }
      } catch { /* malformed JSON, skip */ }
    }
  }

  // Add reserved ports
  for (const p of RESERVED_PORTS) used.add(p)

  return used
}

/**
 * Allocate a single available port.
 * Returns the port number.
 * Throws if no ports available in range.
 */
export function allocatePort() {
  const used = getUsedPorts()
  for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port++) {
    if (!used.has(port)) return port
  }
  throw new Error(`No available ports in range ${PORT_RANGE_START}-${PORT_RANGE_END}`)
}

/**
 * Allocate multiple consecutive ports.
 * Returns an array of port numbers.
 * Throws if not enough ports available.
 */
export function allocatePorts(count) {
  if (count <= 0) return []
  const used = getUsedPorts()
  const allocated = []
  for (let port = PORT_RANGE_START; port <= PORT_RANGE_END && allocated.length < count; port++) {
    if (!used.has(port)) allocated.push(port)
  }
  if (allocated.length < count) {
    throw new Error(`Could not allocate ${count} ports — only ${allocated.length} available`)
  }
  return allocated
}

/**
 * Check if a specific port is available.
 */
export function isPortAvailable(port) {
  const used = getUsedPorts()
  return !used.has(port)
}
