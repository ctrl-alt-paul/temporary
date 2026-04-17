/**
 * Per-project Dex overrides — embedded in the project settings dialog.
 * Autonomy mode, max concurrent sub-agents, Telegram subscription level.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §9.2, docs/dex/10c-settings-page.md §4
 * @module features/dex/settings/ProjectDexSettings
 */
import { useState, useEffect } from 'react'
import { BrainCircuit } from 'lucide-react'
import { invokeTool } from '@/services/DexHqService'
import { fetchJson } from '@/services/apiClient'
import type { DexAutonomyMode } from '@/types/dex'

interface Props {
  projectId: string
  currentMode: DexAutonomyMode
}

/**
 * Renders a "Dex" section for the project settings dialog.
 * Allows overriding autonomy mode and max concurrent sub-agents.
 */
export function ProjectDexSettings({ projectId, currentMode }: Props) {
  const [mode, setMode] = useState<DexAutonomyMode>(currentMode)
  const [maxConcurrent, setMaxConcurrent] = useState(2)
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  // Load project-specific concurrent override if any
  useEffect(() => {
    fetchJson<{ project: { max_concurrent_agents?: number } }>(`/dex/read/projects/${projectId}`)
      .then(d => {
        if (d.project?.max_concurrent_agents) setMaxConcurrent(d.project.max_concurrent_agents)
      })
      .catch(() => {})
  }, [projectId])

  const handleModeChange = async (newMode: DexAutonomyMode) => {
    setMode(newMode)
    setSaving(true)
    setSavedMsg(null)
    try {
      await invokeTool('set_autonomy_mode', { project_id: projectId, mode: newMode }, { actor: 'ceo' })
      setSavedMsg('Saved')
      setTimeout(() => setSavedMsg(null), 2000)
    } catch (err) {
      console.error('[ProjectDexSettings] Mode change failed:', err)
      setSavedMsg('Failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-1">
        <BrainCircuit className="w-4 h-4 text-accent-cyan" />
        <h4 className="text-sm font-semibold text-text-primary">Dex</h4>
        {savedMsg && (
          <span className={`text-xs ml-auto ${savedMsg === 'Saved' ? 'text-accent-green' : 'text-accent-red'}`}>
            {savedMsg}
          </span>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <label className="text-xs text-text-secondary block mb-1">Autonomy mode</label>
          <p className="text-[10px] text-text-tertiary mb-1.5">
            How much freedom Dex has for this project. Manual = Dex recommends, you act. Supervised = Dex acts within your allowlist. Autonomous = full freedom within budget.
          </p>
          <select
            value={mode}
            onChange={e => handleModeChange(e.target.value as DexAutonomyMode)}
            disabled={saving}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary disabled:opacity-50"
          >
            <option value="manual">Manual</option>
            <option value="supervised">Supervised</option>
            <option value="autonomous">Autonomous</option>
            <option value="continuous">Continuous</option>
          </select>
        </div>

        <div>
          <label className="text-xs text-text-secondary block mb-1">Max concurrent sub-agents</label>
          <p className="text-[10px] text-text-tertiary mb-1.5">
            Maximum sub-agent tasks running simultaneously for this project. Overrides the global cap.
          </p>
          <input
            type="number"
            min={1}
            max={10}
            value={maxConcurrent}
            onChange={e => setMaxConcurrent(Number(e.target.value))}
            className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
          />
        </div>
      </div>
    </div>
  )
}
