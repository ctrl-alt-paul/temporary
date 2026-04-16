/**
 * Dex HQ — the CEO's daily driver page. Three-column layout on desktop
 * (left rail, chat centre, canvas right), tabbed on mobile.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §2, docs/dex/10d-routing-layout.md
 */
import { useState, useEffect, useCallback } from 'react'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { PulseStrip } from '@/features/dex/components/PulseStrip'
import { LeftRail } from '@/features/dex/components/LeftRail'
import { ChatPanel } from '@/features/dex/components/ChatPanel'
import { CanvasPanel } from '@/features/dex/components/CanvasPanel'
import { DexHqMobile } from '@/features/dex/DexHqMobile'
import { DexGuidePanel } from '@/features/dex/components/DexGuidePanel'
import { useDexSessions } from '@/features/dex/hooks/useDexSessions'

export default function DexHqPage() {
  const isDesktop = useIsDesktop()
  const {
    sessions, allSessions, activeSession, setActiveSessionId,
    ensureGlobal, selectedProjectId, setSelectedProjectId,
    createNewProjectSession, createNewAdhocSession,
  } = useDexSessions()

  const [canvasVisible, setCanvasVisible] = useState(true)
  const [activeCanvasTab, setActiveCanvasTab] = useState<string>('activity')
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [pendingInsert, setPendingInsert] = useState<string | null>(null)

  // Ensure global session exists on mount
  useEffect(() => { ensureGlobal() }, [ensureGlobal])

  /** Switch canvas to a specific tab (used by pulse strip clicks, approval chips) */
  const showCanvasTab = useCallback((tab: string) => {
    setActiveCanvasTab(tab)
    setCanvasVisible(true)
  }, [])

  if (!isDesktop) {
    return (
      <>
        <DexHqMobile
          sessions={sessions}
          allSessions={allSessions}
          activeSession={activeSession}
          onSelectSession={setActiveSessionId}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onNewProjectSession={createNewProjectSession}
          onNewAdhocSession={createNewAdhocSession}
          activeCanvasTab={activeCanvasTab}
          onCanvasTabChange={setActiveCanvasTab}
          onOpenGuide={() => setGuideOpen(true)}
        />
        <DexGuidePanel
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          onInsertPrompt={(prompt) => { setPendingInsert(prompt); setGuideOpen(false) }}
        />
      </>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PulseStrip onShowCanvasTab={showCanvasTab} onOpenGuide={() => setGuideOpen(true)} />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <LeftRail
          sessions={sessions}
          activeSessionId={activeSession?.id ?? null}
          onSelectSession={setActiveSessionId}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onNewProjectSession={createNewProjectSession}
          onNewAdhocSession={createNewAdhocSession}
          collapsed={railCollapsed}
          onToggleCollapse={() => setRailCollapsed(c => !c)}
        />
        <ChatPanel
          session={activeSession}
          className="flex-1 min-w-0"
          pendingInsert={pendingInsert}
          onInsertConsumed={() => setPendingInsert(null)}
        />
        {canvasVisible ? (
          <CanvasPanel
            activeTab={activeCanvasTab}
            onTabChange={setActiveCanvasTab}
            onClose={() => setCanvasVisible(false)}
            selectedProjectId={selectedProjectId}
            activeSessionId={activeSession?.id}
            className="w-[380px] shrink-0"
          />
        ) : (
          <div className="w-10 shrink-0 border-l border-border bg-bg-secondary flex flex-col items-center pt-2 gap-2">
            {/* Icon rail — click to reopen canvas */}
            {['activity', 'approvals', 'plan', 'history'].map(tab => (
              <button
                key={tab}
                type="button"
                onClick={() => showCanvasTab(tab)}
                className="w-8 h-8 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors text-[10px] font-medium uppercase"
                title={tab}
              >
                {tab[0]}
              </button>
            ))}
          </div>
        )}
      </div>

      <DexGuidePanel
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onInsertPrompt={(prompt) => { setPendingInsert(prompt); setGuideOpen(false) }}
      />
    </div>
  )
}
