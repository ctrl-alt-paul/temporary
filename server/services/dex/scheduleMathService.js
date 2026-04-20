/**
 * @module dex/scheduleMathService
 * §09 §3 — slot math for DraftPlan scheduling. Rounds task durations up to
 * the SLOT_MIN boundary (default 15m) and stacks tasks back-to-back from a
 * starting time, honouring pack mode and window constraints.
 *
 * Pure function — no DB writes. `scheduling_slot_min` is read from settings
 * at call time so CEO can tune without restart.
 *
 * Spec: docs/dex/phase-e/09-calendar-intelligence.md §3, §4, §5
 */
import * as settings from './settingsService.js'

const DEFAULT_SLOT_MIN = 15

/**
 * @typedef {Object} TaskInput
 * @property {string} task_id
 * @property {number} estimated_duration_min
 *
 * @typedef {Object} Block
 * @property {string} task_id
 * @property {string} scheduled_at                  ISO
 * @property {string} block_end                     ISO
 * @property {number} block_duration_min            rounded up to SLOT_MIN
 *
 * @typedef {Object} WorkingHours
 * @property {string} start                         "HH:MM"
 * @property {string} end                           "HH:MM"
 *
 * @typedef {Object} WindowConstraints
 * @property {number} [window_hours]                plan must fit within this window
 * @property {string} [deadline]                    ISO — last block_end must be ≤ deadline
 * @property {WorkingHours} [working_hours]         shift forward to next valid window
 * @property {boolean} [skip_weekends]              defer Sat/Sun tasks to Monday
 * @property {Array<{start: string, end: string}>} [exclude]   CEO-blocked ranges
 */

/**
 * Compute scheduled_at + block_end for each task in sequence.
 *
 * @param {Object} input
 * @param {string} input.startAt                    ISO starting time
 * @param {TaskInput[]} input.tasks
 * @param {'strict'|'pack-forward'} [input.packMode]
 * @param {number} [input.slotMin]                  override for the per-plan slot floor
 * @param {WindowConstraints} [input.constraints]
 * @returns {{blocks: Block[], warnings: string[]}}
 */
export function computeBlocks({ startAt, tasks, packMode, slotMin: slotMinOverride, constraints = {} }) {
  if (!startAt) throw new Error('computeBlocks: startAt required')
  if (!Array.isArray(tasks)) throw new Error('computeBlocks: tasks[] required')

  const overrideMin = Number(slotMinOverride)
  const slotMin = Number.isFinite(overrideMin) && overrideMin > 0
    ? overrideMin
    : (Number(settings.get('scheduling_slot_min', DEFAULT_SLOT_MIN)) || DEFAULT_SLOT_MIN)
  const pack = packMode || settings.get('scheduling_pack_mode', 'strict')
  const warnings = []

  const deadlineMs = constraints.deadline ? new Date(constraints.deadline).getTime() : null
  const windowEndMs = constraints.window_hours
    ? new Date(startAt).getTime() + constraints.window_hours * 60 * 60 * 1000
    : null

  const blocks = []
  let cursor = ceilToSlot(new Date(startAt), slotMin)

  for (const task of tasks) {
    const raw = Math.max(task.estimated_duration_min || 0, slotMin)
    const duration = Math.ceil(raw / slotMin) * slotMin
    let start = cursor
    start = applyWorkingHours(start, constraints.working_hours)
    start = applySkipWeekends(start, constraints.skip_weekends)
    start = applyExclusions(start, duration, constraints.exclude)

    const end = new Date(start.getTime() + duration * 60 * 1000)
    blocks.push({
      task_id: task.task_id,
      scheduled_at: start.toISOString(),
      block_end: end.toISOString(),
      block_duration_min: duration,
    })

    cursor = pack === 'pack-forward' ? end : end
    // Both modes chain back-to-back at plan-creation time. The 'pack-forward'
    // difference surfaces at dispatch when a block finishes early — the
    // scheduler's cascade-shift (§8) handles that; planner output identical.
  }

  if (windowEndMs != null && blocks.length > 0) {
    const lastEnd = new Date(blocks[blocks.length - 1].block_end).getTime()
    if (lastEnd > windowEndMs) {
      const over = Math.round((lastEnd - windowEndMs) / 60000)
      warnings.push(`Plan exceeds requested window by ${over} min`)
    }
  }

  if (deadlineMs != null && blocks.length > 0) {
    const lastEnd = new Date(blocks[blocks.length - 1].block_end).getTime()
    if (lastEnd > deadlineMs) {
      const over = Math.round((lastEnd - deadlineMs) / 60000)
      warnings.push(`Plan exceeds deadline by ${over} min`)
    }
  }

  return { blocks, warnings }
}

// ─── Rounding ─────────────────────────────────────────────────────────────

function ceilToSlot(date, slotMin) {
  const ms = date.getTime()
  const slotMs = slotMin * 60 * 1000
  const rem = ms % slotMs
  if (rem === 0) return new Date(ms)
  return new Date(ms + (slotMs - rem))
}

// ─── Working hours ────────────────────────────────────────────────────────

function applyWorkingHours(date, workingHours) {
  if (!workingHours || !workingHours.start || !workingHours.end) return date
  const [startH, startM] = workingHours.start.split(':').map(Number)
  const [endH, endM] = workingHours.end.split(':').map(Number)

  const d = new Date(date)
  const hoursStart = startH * 60 + startM
  const hoursEnd = endH * 60 + endM
  const mins = d.getHours() * 60 + d.getMinutes()

  if (mins < hoursStart) {
    d.setHours(startH, startM, 0, 0)
    return d
  }
  if (mins >= hoursEnd) {
    // push to next day's working start
    d.setDate(d.getDate() + 1)
    d.setHours(startH, startM, 0, 0)
  }
  return d
}

// ─── Skip weekends ────────────────────────────────────────────────────────

function applySkipWeekends(date, skipWeekends) {
  if (!skipWeekends) return date
  const d = new Date(date)
  const day = d.getDay()
  if (day === 6) {
    // Saturday → Monday
    d.setDate(d.getDate() + 2)
    d.setHours(9, 0, 0, 0)
  } else if (day === 0) {
    // Sunday → Monday
    d.setDate(d.getDate() + 1)
    d.setHours(9, 0, 0, 0)
  }
  return d
}

// ─── CEO-blocked ranges ───────────────────────────────────────────────────

function applyExclusions(startDate, durationMin, excludes) {
  if (!excludes || excludes.length === 0) return startDate
  const durMs = durationMin * 60 * 1000
  let cursor = new Date(startDate)

  for (let i = 0; i < 20; i += 1) {
    // Bounded loop — in pathological configs (exclusions that cover
    // everything) we'd otherwise spin. 20 iterations is plenty for real plans.
    const conflict = excludes.find(ex => {
      const exStart = new Date(ex.start).getTime()
      const exEnd = new Date(ex.end).getTime()
      const blockStart = cursor.getTime()
      const blockEnd = blockStart + durMs
      return blockStart < exEnd && blockEnd > exStart
    })
    if (!conflict) return cursor
    cursor = new Date(new Date(conflict.end).getTime())
  }
  return cursor
}

export const __test__ = { ceilToSlot, applyWorkingHours, applySkipWeekends, applyExclusions }
