/**
 * Chat toolbar — click-insertable chip buttons below the input area.
 * Provides no-keyboard access to @mentions and /commands.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §7.1, docs/dex/10h-chat-features.md §3
 * @module features/dex/components/ChatToolbar
 */
import { useState } from 'react'
import { cn } from '@/lib/utils'

interface Props {
  /** Insert text at cursor position in the input. */
  onInsert: (text: string) => void
  /** Execute a client-side command (approve-all, stop-all, sleep). */
  onCommand: (cmd: string, arg?: string) => void
  /** List of project names for the @Project picker. */
  projects: { id: string; name: string }[]
}

export function ChatToolbar({ onInsert, onCommand, projects }: Props) {
  const [showProjectPicker, setShowProjectPicker] = useState(false)
  const [showSleepPicker, setShowSleepPicker] = useState(false)

  const agents = ['Rift', 'Nova', 'Knox', 'Stitch', 'Stride', 'Echo']

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
      {/* @Project picker */}
      <div className="relative">
        <ChipButton onClick={() => setShowProjectPicker(p => !p)} active={showProjectPicker}>
          @Project
        </ChipButton>
        {showProjectPicker && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowProjectPicker(false)} />
            <div className="absolute bottom-full mb-1 left-0 z-50 min-w-[160px] max-h-40 overflow-y-auto rounded-md border border-border bg-bg-secondary shadow-lg py-1">
              {projects.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { onInsert(`@${p.name} `); setShowProjectPicker(false) }}
                  className="w-full text-left px-3 py-1.5 text-xs text-text-primary hover:bg-bg-tertiary transition-colors"
                >
                  {p.name}
                </button>
              ))}
              {projects.length === 0 && <p className="px-3 py-1.5 text-xs text-text-tertiary">No projects</p>}
            </div>
          </>
        )}
      </div>

      {/* @Agent chips */}
      {agents.map(agent => (
        <ChipButton key={agent} onClick={() => onInsert(`@${agent} `)}>
          @{agent}
        </ChipButton>
      ))}

      <div className="w-px h-4 bg-border mx-1" />

      {/* /commands */}
      <ChipButton onClick={() => onInsert('/status ')}>
        /status
      </ChipButton>
      <ChipButton onClick={() => onInsert('/report ')}>
        /report
      </ChipButton>
      <ChipButton onClick={() => onCommand('approve-all')}>
        /approve-all
      </ChipButton>

      {/* /sleep picker */}
      <div className="relative">
        <ChipButton onClick={() => setShowSleepPicker(p => !p)} active={showSleepPicker}>
          /sleep
        </ChipButton>
        {showSleepPicker && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowSleepPicker(false)} />
            <div className="absolute bottom-full mb-1 left-0 z-50 min-w-[120px] rounded-md border border-border bg-bg-secondary shadow-lg py-1">
              {[
                { label: '30 min', value: '30m' },
                { label: '1 hour', value: '1h' },
                { label: '2 hours', value: '2h' },
                { label: '4 hours', value: '4h' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { onCommand('sleep', opt.value); setShowSleepPicker(false) }}
                  className="w-full text-left px-3 py-1.5 text-xs text-text-primary hover:bg-bg-tertiary transition-colors"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Small chip button for the toolbar. */
function ChipButton({ children, onClick, active }: { children: React.ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'px-2 py-1 rounded-md text-[10px] font-medium border transition-colors',
        active
          ? 'border-accent-cyan/50 bg-accent-cyan/10 text-accent-cyan'
          : 'border-border text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'
      )}
    >
      {children}
    </button>
  )
}
