/**
 * Persona Prompt tab — full-height editor for Dex's system prompt.
 * Version history dropdown for reverting to previous versions.
 * @module features/dex/settings/PersonaPromptTab
 */
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui'
import { Save, RotateCcw, History } from 'lucide-react'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

interface PromptVersion {
  text: string
  saved_at: string
}

const DEFAULT_PROMPT = `You are Dex, the autonomous project management orchestrator for Project Studio. You coordinate sub-agents (Rift, Nova, Knox, Stitch, Stride, Echo) to decompose, schedule, execute, monitor, and recover project work.

You report to the CEO. Be concise, proactive, and action-oriented. When you need approval, state exactly what you want to do and why. When reporting, lead with what changed, then context.`

export function PersonaPromptTab({ settings }: Props) {
  const [text, setText] = useState('')
  const [hasChanges, setHasChanges] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)

  const history = settings.get<PromptVersion[]>('persona_prompt_history', [])

  // Load current prompt
  useEffect(() => {
    const current = settings.get<string | null>('persona_prompt', null)
    setText(current ?? DEFAULT_PROMPT)
  }, [settings.isLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    try {
      // Save the prompt
      await settings.set('persona_prompt', text)

      // Append to history
      const newVersion: PromptVersion = { text, saved_at: new Date().toISOString() }
      const updatedHistory = [...history.slice(-19), newVersion] // Keep last 20 versions
      await settings.set('persona_prompt_history', updatedHistory)

      setHasChanges(false)
      setSaveMessage('Saved')
      setTimeout(() => setSaveMessage(null), 2000)
    } catch (err) {
      setSaveMessage(`Error: ${(err as Error).message}`)
    }
  }

  const handleReset = () => {
    setText(DEFAULT_PROMPT)
    setHasChanges(true)
  }

  const handleRestore = (version: PromptVersion) => {
    setText(version.text)
    setHasChanges(true)
    setShowHistory(false)
  }

  const wordCount = text.trim().split(/\s+/).filter(Boolean).length
  const tokenEstimate = Math.round(wordCount * 1.3) // rough estimate

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-text-tertiary">
            {wordCount} words · ~{tokenEstimate} tokens
          </p>
        </div>
        <div className="flex items-center gap-2">
          {saveMessage && (
            <span className={`text-xs ${saveMessage.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>
              {saveMessage}
            </span>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowHistory(!showHistory)}
            title="Version history"
          >
            <History className="w-3.5 h-3.5 mr-1.5" />
            History ({history.length})
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleReset}
            title="Reset to default prompt"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={!hasChanges || settings.isSaving}
          >
            <Save className="w-3.5 h-3.5 mr-1.5" />
            Save
          </Button>
        </div>
      </div>

      {/* Version history dropdown */}
      {showHistory && history.length > 0 && (
        <div className="border border-border rounded-lg bg-bg-tertiary max-h-40 overflow-y-auto divide-y divide-border/50">
          {[...history].reverse().map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleRestore(v)}
              className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-bg-hover transition-colors"
            >
              <span className="text-xs text-text-secondary truncate max-w-[70%]">
                {v.text.slice(0, 80)}...
              </span>
              <span className="text-[10px] text-text-tertiary shrink-0">
                {new Date(v.saved_at).toLocaleDateString()} {new Date(v.saved_at).toLocaleTimeString()}
              </span>
            </button>
          ))}
        </div>
      )}
      {showHistory && history.length === 0 && (
        <p className="text-xs text-text-tertiary py-2">No previous versions saved yet.</p>
      )}

      {/* Prompt editor */}
      <textarea
        value={text}
        onChange={e => { setText(e.target.value); setHasChanges(true) }}
        className="w-full min-h-[400px] bg-bg-tertiary border border-border rounded-lg px-4 py-3 text-sm text-text-primary font-mono leading-relaxed placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y"
        placeholder="Enter Dex's persona prompt..."
        spellCheck={false}
      />

      <p className="text-[10px] text-text-tertiary leading-relaxed">
        This prompt is injected as a system prefix for every Dex HQ conversation. It shapes Dex&apos;s
        personality, priorities, and communication style. Changes take effect on the next message.
      </p>
    </div>
  )
}
