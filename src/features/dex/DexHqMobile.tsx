/**
 * Dex HQ mobile layout — single-column tabbed view (Chat | Canvas).
 * Collapsed pulse strip, projects drawer, session selector.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §8, docs/dex/10m-mobile.md
 */
import { useState } from 'react'
import { MessageSquare, LayoutGrid } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PulseStrip } from '@/features/dex/components/PulseStrip'
import { ChatPanel } from '@/features/dex/components/ChatPanel'
import { CanvasPanel } from '@/features/dex/components/CanvasPanel'
import type { DexSession } from '@/types/dex'

interface Props {
  sessions: DexSession[]
  activeSession: DexSession | null
  onSelectSession: (id: string) => void
  selectedProjectId: string | null
  onSelectProject: (id: string | null) => void
  activeCanvasTab: string
  onCanvasTabChange: (tab: string) => void
}

export function DexHqMobile({
  activeSession,
  selectedProjectId,
  activeCanvasTab,
  onCanvasTabChange,
}: Props) {
  const [mobileTab, setMobileTab] = useState<'chat' | 'canvas'>('chat')

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PulseStrip compact onShowCanvasTab={(tab) => { onCanvasTabChange(tab); setMobileTab('canvas') }} />

      {/* Tab bar */}
      <div className="flex border-b border-border bg-bg-secondary shrink-0">
        <button
          onClick={() => setMobileTab('chat')}
          className={cn(
            'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors',
            mobileTab === 'chat' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
          )}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Chat
        </button>
        <button
          onClick={() => setMobileTab('canvas')}
          className={cn(
            'flex-1 flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors',
            mobileTab === 'canvas' ? 'text-accent-cyan border-b-2 border-accent-cyan' : 'text-text-tertiary'
          )}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          Canvas
        </button>
      </div>

      {/* Content */}
      {mobileTab === 'chat' ? (
        <ChatPanel session={activeSession} className="flex-1" />
      ) : (
        <CanvasPanel
          activeTab={activeCanvasTab}
          onTabChange={onCanvasTabChange}
          selectedProjectId={selectedProjectId}
          activeSessionId={activeSession?.id}
          className="flex-1"
        />
      )}
    </div>
  )
}
