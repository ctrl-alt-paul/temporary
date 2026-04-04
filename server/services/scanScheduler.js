/**
 * Scan Scheduler — interval-based scheduler that checks scan profiles and runs due scans.
 *
 * Call startScheduler() once at server startup. It checks every minute for profiles
 * with enabled=1 and a schedule, compares next_run_at vs now, and executes overdue scans.
 */

import * as scanProfileRepo from '../repos/scanProfileRepo.js'
import * as scanRunRepo from '../repos/scanRunRepo.js'
import { createAndExecuteScan } from './scanRunService.js'

// ─── State ──────────────────────────────────────────────────────────────────

let intervalId = null
let running = false
let monthlySpend = 0
let monthlyBudget = 10.0 // default $10/month
let currentMonth = new Date().getMonth()

// ─── Public API ─────────────────────────────────────────────────────────────

export function startScheduler(intervalMs = 60_000) {
  if (running) return
  running = true

  // Initialise next_run_at for any profiles that need it
  initProfileSchedules()

  intervalId = setInterval(() => tick(), intervalMs)
  console.log(`[Scheduler] Started — checking every ${intervalMs / 1000}s`)
}

export function stopScheduler() {
  if (!running) return
  if (intervalId) clearInterval(intervalId)
  intervalId = null
  running = false
  console.log('[Scheduler] Stopped')
}

export function getStatus() {
  return {
    running,
    monthlySpend: Math.round(monthlySpend * 10000) / 10000,
    monthlyBudget,
  }
}

export function setMonthlyBudget(budget) {
  monthlyBudget = Math.max(0, Number(budget) || 0)
}

// ─── Core Loop ──────────────────────────────────────────────────────────────

function tick() {
  try {
    resetMonthlySpendIfNeeded()

    const profiles = scanProfileRepo.findEnabled()
    const now = new Date()

    for (const profile of profiles) {
      if (!profile.schedule) continue
      if (!profile.next_run_at) {
        // Calculate initial next_run_at
        const nextRun = calculateNextRun(profile.schedule, profile.last_run_at)
        if (nextRun) {
          scanProfileRepo.updateFields(profile.id, { next_run_at: nextRun })
        }
        continue
      }

      const nextRunAt = new Date(profile.next_run_at)
      if (nextRunAt > now) continue

      // Budget check — global monthly cap
      if (monthlySpend >= monthlyBudget) {
        console.log(`[Scheduler] Monthly budget ($${monthlyBudget}) exceeded, skipping "${profile.name}"`)
        continue
      }

      // Profile budget cap check
      const profileCap = profile.budget_cap_usd || Infinity
      const profileMonthlySpend = getProfileMonthlySpend(profile.id)
      if (profileMonthlySpend >= profileCap) {
        console.log(`[Scheduler] Profile "${profile.name}" budget cap ($${profileCap}) exceeded, skipping`)
        continue
      }

      // Execute the scan
      console.log(`[Scheduler] Running profile "${profile.name}" (${profile.mode}/${profile.depth})`)
      try {
        const config = typeof profile.config_json === 'string'
          ? profile.config_json
          : JSON.stringify(profile.config_json)

        createAndExecuteScan(profile.mode, profile.depth, config, 'scheduled')

        const nowIso = new Date().toISOString()
        const nextRun = calculateNextRun(profile.schedule, nowIso)
        scanProfileRepo.updateFields(profile.id, {
          last_run_at: nowIso,
          next_run_at: nextRun,
        })
      } catch (err) {
        console.error(`[Scheduler] Failed to run profile "${profile.name}":`, err.message)
      }
    }

    // Refresh monthly spend from completed runs
    refreshMonthlySpend()
  } catch (err) {
    console.error('[Scheduler] Tick error:', err.message)
  }
}

// ─── Schedule Calculation ───────────────────────────────────────────────────

/**
 * Calculate the next run time from a schedule string.
 * Supported: 'hourly', 'daily', 'weekly', 'monthly', or a number (minutes between runs).
 */
export function calculateNextRun(schedule, lastRunAt) {
  if (!schedule) return null

  const base = lastRunAt ? new Date(lastRunAt) : new Date()
  let intervalMs

  switch (schedule) {
    case 'hourly':
      intervalMs = 60 * 60 * 1000
      break
    case 'daily':
      intervalMs = 24 * 60 * 60 * 1000
      break
    case 'weekly':
      intervalMs = 7 * 24 * 60 * 60 * 1000
      break
    case 'monthly':
      intervalMs = 30 * 24 * 60 * 60 * 1000
      break
    default: {
      const minutes = Number(schedule)
      if (isNaN(minutes) || minutes <= 0) return null
      intervalMs = minutes * 60 * 1000
      break
    }
  }

  return new Date(base.getTime() + intervalMs).toISOString()
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function initProfileSchedules() {
  const profiles = scanProfileRepo.findEnabled()
  for (const profile of profiles) {
    if (profile.schedule && !profile.next_run_at) {
      const nextRun = calculateNextRun(profile.schedule, profile.last_run_at)
      if (nextRun) {
        scanProfileRepo.updateFields(profile.id, { next_run_at: nextRun })
      }
    }
  }
}

function resetMonthlySpendIfNeeded() {
  const now = new Date()
  if (now.getMonth() !== currentMonth) {
    monthlySpend = 0
    currentMonth = now.getMonth()
    console.log('[Scheduler] Monthly spend reset')
  }
}

function refreshMonthlySpend() {
  try {
    const runs = scanRunRepo.listAll()
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

    monthlySpend = runs
      .filter(r => r.created_at >= monthStart && r.cost_usd)
      .reduce((sum, r) => sum + (r.cost_usd || 0), 0)
  } catch {
    // Non-critical — keep existing estimate
  }
}

function getProfileMonthlySpend(profileId) {
  try {
    const runs = scanRunRepo.listAll()
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

    // Match runs from this profile by checking config — scan_runs don't have profile_id
    // so we rely on the monthly global spend for profiles; this is a simple cap check
    return monthlySpend
  } catch {
    return 0
  }
}
