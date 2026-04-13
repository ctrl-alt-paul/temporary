/**
 * ChatSettingsDialog — shared settings dialog for chat surface context injection.
 * Used by Ideas Lab and Project Chat pages via a settings cog icon.
 * Controls threshold (hours before full re-injection) and turn refresh count
 * (periodic instruction reminder interval).
 */
import { useState, useEffect } from 'react'
import { FormDialog } from './FormDialog'
import type { ChatSurfaceSettings } from '@/services/ChatSettingsService'

interface ChatSettingsDialogProps {
  open: boolean
  onClose: () => void
  settings: ChatSurfaceSettings | null
  onSave: (updates: Partial<ChatSurfaceSettings>) => Promise<void>
  loading?: boolean
}

export function ChatSettingsDialog({
  open, onClose, settings, onSave, loading = false,
}: ChatSettingsDialogProps) {
  const [thresholdHours, setThresholdHours] = useState(1)
  const [turnRefreshCount, setTurnRefreshCount] = useState(15)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (settings) {
      setThresholdHours(settings.threshold_hours)
      setTurnRefreshCount(settings.turn_refresh_count)
    }
  }, [settings])

  const handleSubmit = async () => {
    setSaving(true)
    try {
      await onSave({
        threshold_hours: thresholdHours,
        turn_refresh_count: turnRefreshCount,
      })
      onClose()
    } catch (err) {
      console.error('[ChatSettings] Save failed:', err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      onSubmit={handleSubmit}
      title="Chat Context Settings"
      submitLabel="Save"
      loading={saving || loading}
    >
      <div className="space-y-5">
        {/* Threshold hours */}
        <div>
          <label className="block text-xs font-medium text-text-primary mb-1">
            Re-injection threshold (hours)
          </label>
          <p className="text-[10px] text-text-tertiary mb-2">
            If you come back after this many hours, the full system prompt and canvas state
            will be re-sent to the agent. This prevents context loss in long breaks.
          </p>
          <input
            type="number"
            min={0.1}
            max={72}
            step={0.5}
            value={thresholdHours}
            onChange={(e) => setThresholdHours(Number(e.target.value) || 1)}
            className="w-full bg-bg-primary border border-border rounded-md px-3 py-1.5 text-sm text-text-primary focus:border-accent-cyan focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
          />
        </div>

        {/* Turn refresh count */}
        <div>
          <label className="block text-xs font-medium text-text-primary mb-1">
            Periodic reminder interval (turns)
          </label>
          <p className="text-[10px] text-text-tertiary mb-2">
            Every N user messages, a lightweight behavioural reminder is sent to keep the agent
            aligned with extraction rules and conversation goals. Prevents instruction drift
            in long sessions.
          </p>
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            value={turnRefreshCount}
            onChange={(e) => setTurnRefreshCount(Math.round(Number(e.target.value) || 15))}
            className="w-full bg-bg-primary border border-border rounded-md px-3 py-1.5 text-sm text-text-primary focus:border-accent-cyan focus:outline-none focus:ring-1 focus:ring-accent-cyan/30"
          />
        </div>

        {/* Info block */}
        <div className="bg-bg-tertiary border border-border rounded-md px-3 py-2">
          <p className="text-[10px] text-text-tertiary leading-relaxed">
            <strong className="text-text-secondary">How it works:</strong> On each message,
            the system evaluates 5 rules (first match wins): (1) first turn → full context,
            (2) continuation → gap line only, (3) canvas changed → refresh with updated state,
            (4) time gap exceeded threshold → full re-injection, (5) periodic reminder every N turns.
          </p>
        </div>
      </div>
    </FormDialog>
  )
}
