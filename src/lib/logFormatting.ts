/**
 * Pipeline log formatting — parses raw DB log entries into human-readable messages.
 * Used by usePipelineRunner for hydration from persisted pipeline logs.
 * @module lib/logFormatting
 */

import { formatTime as formatTimeFull } from '@/services/dateTimeFormat'

/** Format an ISO timestamp to a short time string. */
export function formatTimeFromIso(iso: string): string {
  return formatTimeFull(iso) || iso
}

/**
 * Format a raw DB log entry (event object) into a human-readable message.
 * Returns null for events that shouldn't appear in the log.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function formatRawLogEntry(entry: Record<string, any>): { time: string; message: string } | null {
  const time = formatTimeFromIso(entry.time)
  switch (entry.event) {
    case 'pipeline_started':
      return { time, message: `🚀 Pipeline started from ${entry.fromStage ?? '?'} stage` }
    case 'task_started':
      return { time, message: `▶ Running: ${entry.title ?? 'task'} (${entry.stage ?? '?'})` }
    case 'task_progress':
      return entry.message ? { time, message: `📋 ${entry.message}` } : null
    case 'task_stall_nudge':
      return { time, message: `⚠️ Task stalled — nudging (${entry.nudgeCount ?? '?'}/${entry.maxNudges ?? '?'})` }
    case 'task_validating':
      return { time, message: `🔍 Validating (attempt ${entry.attempt ?? '?'})...` }
    case 'task_validated':
      return { time, message: `✅ Validation passed${entry.commitHash ? ` (${String(entry.commitHash).slice(0, 7)})` : ''} — attempt ${entry.attempt ?? '?'}` }
    case 'task_validation_failed':
      return { time, message: `⚠️ Validation failed (${entry.attempt ?? '?'}/${entry.maxAttempts ?? '?'})${entry.feedback ? ': ' + String(entry.feedback).slice(0, 120) : ''}` }
    case 'task_complete': {
      const cost = entry.costUsd ? ` (${Number(entry.costUsd).toFixed(4)})` : ''
      return { time, message: `✅ Task complete${cost}` }
    }
    case 'task_failed':
      return { time, message: `❌ Task failed: ${entry.error ?? 'unknown'}` }
    case 'task_blocked':
      return { time, message: `🚫 Task blocked: ${entry.reason ?? ''}` }
    case 'task_cancelled':
      return { time, message: '⏹ Task cancelled' }
    case 'task_skipped':
      return { time, message: `⏭ Skipped: ${entry.title ?? 'task'} — ${entry.reason ?? ''}` }
    case 'stage_skipped':
      return { time, message: `⏭ ${entry.stage ?? ''} — ${entry.reason ?? 'skipped'}` }
    case 'stage_advanced':
      return { time, message: `➡️ Advanced: ${entry.from ?? '?'} → ${entry.to ?? '?'}` }
    case 'pipeline_paused':
      return { time, message: `⏸ Pipeline paused at ${entry.stage ?? '?'} — ${entry.reason ?? ''}` }
    case 'pipeline_complete': {
      const cost = entry.totalCost ? ` · ${Number(entry.totalCost).toFixed(4)}` : ''
      return { time, message: `🏁 Pipeline complete — ${entry.tasksCompleted ?? '?'} tasks${entry.elapsed ? ` · ${entry.elapsed}s` : ''}${cost}` }
    }
    case 'pipeline_error':
      return { time, message: `❌ Pipeline error: ${entry.error ?? ''}` }
    case 'pipeline_cancelled':
      return { time, message: '⏹ Pipeline cancelled' }
    case 'qa_bugs_found': {
      const rec = entry.recommendation === 'block' ? '🔴 Block' : '🟡 Fix Required'
      const autoMsg = entry.autoResume ? ' — auto-resuming build' : ' — paused for CEO review'
      return { time, message: `🐛 QA ${rec}: ${entry.bugCount ?? 0} bug(s) found (round ${entry.round ?? '?'})${autoMsg}` }
    }
    default:
      return entry.message ? { time, message: entry.message } : null
  }
}
