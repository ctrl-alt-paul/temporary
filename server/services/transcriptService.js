/**
 * @module server/services/transcriptService
 * CLI transcript file management — log directory, read/write/delete transcripts.
 * Extracted from cliEngineService.js (R33).
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

// CLI transcript log directory
export const CLI_LOGS_DIR = join(homedir(), '.openclaw/workspace/projects/mission-control/server/data/cli-logs')

/** Ensure the CLI logs directory exists. */
export function ensureCliLogsDir() {
  if (!existsSync(CLI_LOGS_DIR)) mkdirSync(CLI_LOGS_DIR, { recursive: true })
}

/** Get transcript file path for a task attempt. */
export function getTranscriptPath(taskId, attempt = 1) {
  return join(CLI_LOGS_DIR, `${taskId}-${attempt}.jsonl`)
}

/** Delete all CLI transcript files for a task (all attempts). */
export function deleteTaskTranscripts(taskId) {
  if (!existsSync(CLI_LOGS_DIR)) return 0
  let deleted = 0
  try {
    const files = readdirSync(CLI_LOGS_DIR).filter(f => f.startsWith(`${taskId}-`) && f.endsWith('.jsonl'))
    for (const file of files) {
      try { unlinkSync(join(CLI_LOGS_DIR, file)); deleted++ } catch { /* best effort */ }
    }
  } catch { /* dir may not exist */ }
  return deleted
}

/** Read transcript events from disk. Returns array of parsed events. */
export function readTranscript(taskId, attempt = 1) {
  const filePath = getTranscriptPath(taskId, attempt)
  if (!existsSync(filePath)) return []
  try {
    const raw = readFileSync(filePath, 'utf8')
    return raw.trim().split('\n').filter(Boolean).map(line => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
  } catch { return [] }
}

/** Build a compact transcript summary (last N meaningful events). */
export function buildTranscriptSummary(events, maxEvents = 25) {
  const dominated = events.filter(e =>
    e.type === 'assistant' || e.type === 'tool_use' || e.type === 'tool_result' || e.type === 'result'
  ).slice(-maxEvents)
  return JSON.stringify(dominated)
}
