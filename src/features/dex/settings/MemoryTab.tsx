/**
 * Memory settings tab — ledger retention, notes compaction, and manual compact.
 * @module features/dex/settings/MemoryTab
 */
import { useState } from 'react'
import { Button } from '@/components/ui'
import { Loader2 } from 'lucide-react'
import { invokeTool } from '@/services/DexHqService'
import { SettingRow, SettingSection } from './SettingRow'
import type { DexSettingsState } from '@/features/dex/hooks/useDexSettings'

interface Props {
  settings: DexSettingsState
}

export function MemoryTab({ settings }: Props) {
  const [compacting, setCompacting] = useState(false)
  const [compactResult, setCompactResult] = useState<string | null>(null)

  const handleCompactNow = async () => {
    setCompacting(true)
    setCompactResult(null)
    try {
      const result = await invokeTool('compact_notes', {})
      setCompactResult(result.ok ? 'Notes compacted successfully' : (result.error || 'Compaction failed'))
    } catch (err) {
      setCompactResult(`Error: ${(err as Error).message}`)
    } finally {
      setCompacting(false)
    }
  }

  return (
    <div className="space-y-6">
      <SettingSection title="Retention">
        <SettingRow
          label="Ledger retention"
          description="How many days of action history to keep. Older entries are pruned hourly. Longer retention means more history for analysis but larger database."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={365}
              value={settings.get('ledger_retention_days', 90)}
              onChange={e => settings.set('ledger_retention_days', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">days</span>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title="Notes compaction">
        <SettingRow
          label="Compaction cadence"
          description="How often Dex automatically compacts project and global notes to stay within the context token budget. Pinned notes are never compacted."
        >
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={168}
              value={settings.get('notes_compaction_cadence_hours', 24)}
              onChange={e => settings.set('notes_compaction_cadence_hours', Number(e.target.value))}
              className="w-full min-h-[36px] bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary"
            />
            <span className="text-xs text-text-tertiary shrink-0">hours</span>
          </div>
        </SettingRow>

        <SettingRow
          label="Compact now"
          description="Manually trigger notes compaction across all projects and global notes. Useful after a large batch of activity."
          fullWidth
        >
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCompactNow}
              disabled={compacting}
            >
              {compacting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Compact Now'}
            </Button>
            {compactResult && (
              <span className={`text-xs ${compactResult.startsWith('Error') ? 'text-accent-red' : 'text-accent-green'}`}>
                {compactResult}
              </span>
            )}
          </div>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
