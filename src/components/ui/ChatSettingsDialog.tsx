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

const RULES = [
  {
    id: 'R1',
    name: 'First turn',
    color: 'text-accent-cyan',
    description: 'No CLI session exists yet. The full system prompt, complete canvas state, and gap line are sent. This gives the agent everything it needs to understand the idea and how to behave.',
    configurable: false,
  },
  {
    id: 'R2',
    name: 'Continuation',
    color: 'text-text-tertiary',
    description: 'Active session, recent message, no changes. Only a lightweight gap line is sent (~30 tokens) showing canvas completion %, gaps, and thin sections. Keeps the agent steered without wasting context.',
    configurable: false,
  },
  {
    id: 'R3',
    name: 'Canvas refresh',
    color: 'text-accent-amber',
    description: 'The canvas has been updated since the last message (e.g. manual pin, extraction from a previous turn). A mid-weight prompt is sent with the updated canvas state and extraction format rules, but without the full behavioural instructions.',
    configurable: false,
  },
  {
    id: 'R4',
    name: 'Re-injection (time gap)',
    color: 'text-accent-cyan',
    description: 'You came back after a break longer than the threshold below. The full system prompt and canvas state are re-sent, same as R1. This prevents context loss when Claude Code\'s automatic compression has likely discarded earlier instructions.',
    configurable: true,
    setting: 'threshold_hours',
  },
  {
    id: 'R5',
    name: 'Periodic reminder',
    color: 'text-accent-purple',
    description: 'Every N user turns, a lightweight behavioural reminder is injected — key rules, extraction format, and the gap line. Counteracts instruction drift in long sessions where the original prompt is far back in context.',
    configurable: true,
    setting: 'turn_refresh_count',
  },
] as const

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
        {/* Rules reference */}
        <div>
          <label className="block text-xs font-medium text-text-primary mb-2">
            Context injection rules
          </label>
          <p className="text-[10px] text-text-tertiary mb-3">
            On each message, rules are evaluated top-to-bottom. The first match wins.
            You can see which rule fired on each assistant message in the chat.
          </p>
          <div className="space-y-2">
            {RULES.map((rule) => (
              <div key={rule.id} className="bg-bg-tertiary border border-border rounded-md px-3 py-2">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`text-[10px] font-bold ${rule.color}`}>{rule.id}</span>
                  <span className="text-[11px] font-medium text-text-primary">{rule.name}</span>
                </div>
                <p className="text-[10px] text-text-tertiary leading-relaxed">
                  {rule.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Threshold hours — linked to R4 */}
        <div>
          <label className="block text-xs font-medium text-text-primary mb-1">
            <span className="text-accent-cyan font-bold mr-1">R4</span>
            Re-injection threshold (hours)
          </label>
          <p className="text-[10px] text-text-tertiary mb-2">
            How long a break before the full context is re-sent. Lower values
            are safer but use more tokens. Default: 1 hour.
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

        {/* Turn refresh count — linked to R5 */}
        <div>
          <label className="block text-xs font-medium text-text-primary mb-1">
            <span className="text-accent-purple font-bold mr-1">R5</span>
            Periodic reminder interval (turns)
          </label>
          <p className="text-[10px] text-text-tertiary mb-2">
            How many user messages between lightweight reminders. Lower values
            keep the agent more aligned but add ~30 tokens per reminder. Default: 15.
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
      </div>
    </FormDialog>
  )
}
