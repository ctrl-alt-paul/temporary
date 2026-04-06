/**
 * @module features/chat/ScheduleConfirmCard
 * Rich confirmation card rendered when Dex schedules work via <!--schedule:created--> tags.
 */
import { Link } from 'react-router-dom'

export interface ScheduleConfirmJob {
  id: string
  title: string
  scheduledAt: string
  type: string
  model?: string
  notify?: string
}

interface ScheduleConfirmCardProps {
  jobs: ScheduleConfirmJob[]
}

function shortModelName(model: string): string {
  const parts = model.replace('anthropic/', '').replace('claude-', '').split('-')
  const name = parts[0].charAt(0).toUpperCase() + parts[0].slice(1)
  const version = parts[1] || ''
  return `${name} ${version}`.trim()
}

function formatScheduledTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const isToday = date.toDateString() === now.toDateString()
  const isTomorrow = date.toDateString() === new Date(now.getTime() + 86400000).toDateString()

  const time = date.toLocaleTimeString('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Australia/Brisbane',
  })
  if (isToday) return `Tonight ${time}`
  if (isTomorrow) return `Tomorrow ${time}`
  return (
    date.toLocaleDateString('en-AU', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'Australia/Brisbane',
    }) + ` ${time}`
  )
}

export function ScheduleConfirmCard({ jobs }: ScheduleConfirmCardProps) {
  if (!jobs || jobs.length === 0) return null

  const hasNotifyDashboard = jobs.some((j) => j.notify && j.notify !== 'telegram')
  const hasNotifyTelegram = jobs.some((j) => j.notify === 'telegram')

  return (
    <div className="bg-bg-secondary border border-accent-cyan/20 rounded-xl overflow-hidden my-2">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-l-2 border-accent-cyan">
        <span className="text-sm">📅</span>
        <span className="text-sm font-semibold text-text-primary">Scheduled</span>
      </div>

      {/* Job list */}
      <div className="px-4 pb-2 space-y-1.5">
        {jobs.map((job) => (
          <div key={job.id} className="flex items-center gap-2.5 py-1">
            <span className="text-accent-cyan text-xs">✓</span>
            <span className="text-sm text-text-primary flex-1 min-w-0 truncate">
              {job.title}
            </span>
            <span className="text-xs text-text-secondary whitespace-nowrap">
              {formatScheduledTime(job.scheduledAt)}
            </span>
            {job.model && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-bg-tertiary text-text-tertiary whitespace-nowrap">
                {shortModelName(job.model)}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* Notification indicator */}
      {(hasNotifyDashboard || hasNotifyTelegram) && (
        <div className="px-4 pb-2 text-xs text-text-tertiary">
          {hasNotifyDashboard && hasNotifyTelegram
            ? '🔔📱 Dashboard & Telegram notification on completion'
            : hasNotifyTelegram
              ? '📱 Telegram notification on completion'
              : '🔔 Dashboard notification on completion'}
        </div>
      )}

      {/* View Calendar link */}
      <div className="px-4 py-2.5 border-t border-border/50">
        <Link
          to="/calendar"
          className="text-xs text-accent-cyan hover:text-accent-cyan/80 transition-colors"
        >
          View Calendar →
        </Link>
      </div>
    </div>
  )
}
