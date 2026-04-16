import { useState, useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import { useIsDesktop, useIsNarrowMobile } from '@/hooks/useMediaQuery'
import { useStatusData } from './useStatusData'
import { useGitStatus } from './useGitStatus'
import { StatusChip } from './StatusChip'
import { GitBranchChip } from './GitBranchChip'
import { ClaudeMiniCard, CursorMiniCard, CodexMiniCard, MiniMaxMiniCard, GatewayMiniCard } from './StatusBarCards'
import { GitOperationsDialog } from './GitOperationsDialog'
import { gateway } from '@/services'
import { NotificationBell } from '@/components/ui/NotificationBell'
import { useNotificationContext } from '@/contexts/NotificationContext'

type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  connected: 'Connected',
  connecting: 'Connecting',
  disconnected: 'Disconnected',
  error: 'Disconnected',
}

function ConnectionDot({ status }: { status: ConnectionStatus }) {
  const isConnected = status === 'connected'
  const isConnecting = status === 'connecting'

  return (
    <span
      className={cn(
        'h-2 w-2 rounded-full flex-shrink-0',
        isConnected && 'bg-accent-green',
        isConnecting && 'bg-accent-yellow animate-pulse',
        !isConnected && !isConnecting && 'bg-accent-red',
      )}
      style={isConnected ? { boxShadow: tokens.glow.textGreen } : undefined}
    />
  )
}

function ExpandedPanel({ credits, todayUsd, sessionCount }: {
  credits: NonNullable<ReturnType<typeof useStatusData>['credits']>
  todayUsd: number | null
  sessionCount: number | null
}) {
  const isNarrowMobile = useIsNarrowMobile()

  return (
    <div
      className={cn(
        'grid gap-3 pt-2',
        isNarrowMobile ? 'grid-cols-1' : 'grid-cols-2',
      )}
    >
      {credits.claude && <ClaudeMiniCard claude={credits.claude} />}
      {credits.cursor && <CursorMiniCard cursor={credits.cursor} />}
      {credits.codex && <CodexMiniCard codex={credits.codex} />}
      {credits.minimax && <MiniMaxMiniCard minimax={credits.minimax} />}
      {todayUsd != null && sessionCount != null && (
        <GatewayMiniCard todayUsd={todayUsd} sessionCount={sessionCount} />
      )}
    </div>
  )
}

export function StatusBar() {
  const [expanded, setExpanded] = useState(false)
  const [gitDialogOpen, setGitDialogOpen] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(gateway.status)
  const isDesktop = useIsDesktop()
  const isNarrowMobile = useIsNarrowMobile()
  const { chips, todayUsd, sessionCount, credits } = useStatusData()
  const git = useGitStatus()
  const notif = useNotificationContext()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    return gateway.onStatusChange((status) => setConnectionStatus(status))
  }, [])

  const hasCards = credits && (credits.claude || credits.cursor || credits.codex || credits.minimax || todayUsd != null)

  return (
    <>
    <button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      className="border-b border-border bg-bg-secondary px-3 flex-shrink-0 text-left hover:bg-bg-secondary/90 transition-colors w-full"
      style={{ paddingTop: 6, paddingBottom: expanded ? 8 : 6 }}
    >
      {isDesktop ? (
        <div className="space-y-0">
          {/* Collapsed row: dot + status + spend + chips + chevron */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 pr-1">
              <ConnectionDot status={connectionStatus} />
              <span className="text-[11px] font-semibold text-text-secondary whitespace-nowrap">
                {CONNECTION_LABEL[connectionStatus]}
              </span>
            </div>

            {todayUsd != null && (
              <span
                className="text-[11px] font-bold text-accent-cyan tabular-nums whitespace-nowrap pr-1"
                style={{ textShadow: tokens.glow.textCyan }}
              >
                ${todayUsd.toFixed(2)} today
              </span>
            )}

            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              {chips.map((chip) => (
                <StatusChip key={chip.id} chip={chip} />
              ))}
            </div>

            {git?.branch && <GitBranchChip git={git} onClick={(e) => { e.stopPropagation(); setGitDialogOpen(true) }} />}

            <NotificationBell
              notifications={notif.notifications}
              unreadCount={notif.unreadCount}
              countsBySeverity={notif.countsBySeverity}
              onMarkRead={notif.markRead}
              onMarkAllRead={notif.markAllRead}
            />

            <span className="text-text-tertiary text-[11px] ml-1 flex-shrink-0">
              {expanded ? '▴' : '▾'}
            </span>
          </div>

          {/* Expanded panel */}
          <div
            ref={panelRef}
            className="overflow-hidden transition-all duration-300 ease-in-out"
            style={{
              maxHeight: expanded && hasCards ? '500px' : '0px',
              opacity: expanded && hasCards ? 1 : 0,
            }}
          >
            {credits && (
              <ExpandedPanel credits={credits} todayUsd={todayUsd} sessionCount={sessionCount} />
            )}
          </div>
        </div>
      ) : (
        <div>
          {/* Mobile: single scrollable row — dot + status + spend + chips + chevron */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <ConnectionDot status={connectionStatus} />
            <span className="text-[10px] font-semibold text-text-secondary whitespace-nowrap">
              {CONNECTION_LABEL[connectionStatus]}
            </span>
            {todayUsd != null && (
              <span
                className="text-[10px] font-bold text-accent-cyan tabular-nums whitespace-nowrap"
                style={{ textShadow: tokens.glow.textCyan }}
              >
                ${todayUsd.toFixed(2)}
              </span>
            )}
            {chips.map((chip) => (
              <StatusChip key={chip.id} chip={chip} compact />
            ))}
            {!isNarrowMobile && git?.branch && <GitBranchChip git={git} compact onClick={(e) => { e.stopPropagation(); setGitDialogOpen(true) }} />}
            <NotificationBell
              notifications={notif.notifications}
              unreadCount={notif.unreadCount}
              countsBySeverity={notif.countsBySeverity}
              onMarkRead={notif.markRead}
              onMarkAllRead={notif.markAllRead}
            />
            <span className="text-text-tertiary text-[10px] ml-auto flex-shrink-0">
              {expanded ? '▴' : '▾'}
            </span>
          </div>

          {/* Mobile expanded panel */}
          <div
            className={cn(
              'transition-all duration-300 ease-in-out',
              expanded && hasCards ? 'overflow-y-auto overscroll-contain pr-1' : 'overflow-hidden'
            )}
            style={{
              maxHeight: expanded && hasCards ? 'min(60vh, 600px)' : '0px',
              opacity: expanded && hasCards ? 1 : 0,
            }}
          >
            {credits && (
              <ExpandedPanel credits={credits} todayUsd={todayUsd} sessionCount={sessionCount} />
            )}
          </div>
        </div>
      )}
    </button>
    {gitDialogOpen && (
      <GitOperationsDialog open={gitDialogOpen} onClose={() => setGitDialogOpen(false)} />
    )}
  </>
  )
}
