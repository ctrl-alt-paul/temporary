/**
 * Server configuration constants.
 * Centralises paths, ports, and environment overrides used across services and routes.
 * @module server/config
 */

import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

/** Port the HTTP/WS server listens on */
export const PORT = 9091

/** Absolute path to the SQLite database file */
export const DB_PATH = join(__dirname, 'data', 'project-studio.db')

/** Root directory for OS evidence artifacts (Phase 3 — see osArtifactStorage). */
export const OS_ARTIFACTS_DIR = process.env.OS_ARTIFACTS_DIR || join(__dirname, 'data', 'os-artifacts')

/** Absolute path to the DB migrations directory */
export const MIGRATIONS_DIR = join(__dirname, 'db', 'migrations')

/** Root workspace directory (user-overridable via OPENCLAW_WORKSPACE) */
export const WORKSPACE = process.env.OPENCLAW_WORKSPACE || join(homedir(), '.openclaw', 'workspace')

/** Path to the bun binary (used to invoke qmd) */
export const BUN_BIN = process.env.BUN_BIN || join(homedir(), '.bun', 'bin', 'bun')

/** Path to the qmd script (global bun install) */
export const QMD_SCRIPT = process.env.QMD_SCRIPT || join(homedir(), '.bun', 'install', 'global', 'node_modules', '@tobilu', 'qmd', 'dist', 'cli', 'qmd.js')

/** Optional override: if set, use this binary directly instead of bun + script */
export const QMD_BIN = process.env.QMD_BIN || null

/** OAuth/WS scope list for gateway connect */
export const SCOPE_LIST = ['operator.admin', 'operator.approvals', 'operator.pairing', 'operator.read']

/** Absolute path to the server directory (for resolving relative paths) */
export const SERVER_DIR = __dirname

/** Maximum validation attempts before blocking a task (shared between taskRunnerService and orchestratorService) */
export const MAX_VALIDATION_ATTEMPTS = 3
