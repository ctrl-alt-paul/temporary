import { useEffect, useRef, useCallback, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Wifi, WifiOff, Loader2, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tokens } from '@/theme/tokens'
import gateway from '@/services/GatewayService'
import type { ConnectionStatus } from './types'
import '@xterm/xterm/css/xterm.css'

const XTERM_THEME = {
  background: tokens.colors.bg.primary,
  foreground: tokens.colors.text.primary,
  cursor: tokens.colors.accent.cyan,
  cursorAccent: tokens.colors.bg.primary,
  selectionBackground: 'rgba(0, 240, 255, 0.2)', // derived from accent.cyan with alpha
  black: tokens.colors.bg.primary,
  red: tokens.colors.accent.red,
  green: tokens.colors.accent.green,
  yellow: tokens.colors.accent.amber,
  blue: tokens.colors.accent.blue,
  magenta: tokens.colors.accent.magenta,
  cyan: tokens.colors.accent.cyan,
  white: tokens.colors.text.primary,
  brightBlack: tokens.colors.text.tertiary,
  brightRed: tokens.colors.accent.redBright,
  brightGreen: tokens.colors.accent.greenBright,
  brightYellow: tokens.colors.accent.amberBright,
  brightBlue: tokens.colors.accent.blueBright,
  brightMagenta: tokens.colors.accent.magentaBright,
  brightCyan: tokens.colors.accent.cyanBright,
  brightWhite: tokens.colors.accent.whiteBright,
}

export default function TerminalPanel() {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const openedRef = useRef(false)

  const send = useCallback((msg: Record<string, unknown>) => {
    gateway.sendRaw(msg)
  }, [])

  // Initialize xterm + gateway event listener
  useEffect(() => {
    if (!containerRef.current) return

    const term = new XTerm({
      theme: XTERM_THEME,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      fontSize: tokens.fontSize.mono,
      lineHeight: 1.3,
      cursorBlink: true,
      cursorStyle: 'block',
      allowProposedApi: true,
    })

    const fit = new FitAddon()
    const links = new WebLinksAddon()
    term.loadAddon(fit)
    term.loadAddon(links)

    term.open(containerRef.current)
    fit.fit()

    termRef.current = term
    fitRef.current = fit

    // Forward typed input to backend PTY
    term.onData((data) => {
      send({ type: 'terminal.input', data })
    })

    term.onBinary((data) => {
      send({ type: 'terminal.input', data })
    })

    // Listen for terminal messages from gateway WS (multiplexed)
    const unsubEvent = gateway.onEvent((event: any) => {
      if (event.type === 'terminal.data' && typeof event.data === 'string') {
        term.write(event.data)
      } else if (event.type === 'terminal.exited') {
        setStatus('disconnected')
        openedRef.current = false
      }
    })

    // Open terminal if gateway is already connected
    function openTerm() {
      if (openedRef.current) return
      openedRef.current = true
      setStatus('connected')
      send({ type: 'terminal.open', cols: term.cols, rows: term.rows })
    }

    if (gateway.isConnected()) {
      openTerm()
    } else {
      setStatus('connecting')
    }

    // Watch gateway status for connect/disconnect
    const unsubStatus = gateway.onStatusChange((gwStatus) => {
      if (gwStatus === 'connected') {
        openTerm()
      } else if (gwStatus === 'disconnected' || gwStatus === 'error') {
        setStatus('disconnected')
        openedRef.current = false
      }
    })

    // Resize observer
    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
        if (openedRef.current) {
          send({ type: 'terminal.resize', cols: term.cols, rows: term.rows })
        }
      } catch { /* container not ready */ }
    })
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      unsubEvent()
      unsubStatus()
      send({ type: 'terminal.close' })
      openedRef.current = false
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [send])

  const handleReconnect = useCallback(() => {
    termRef.current?.clear()
    openedRef.current = false
    if (gateway.isConnected()) {
      openedRef.current = true
      setStatus('connected')
      send({
        type: 'terminal.open',
        cols: termRef.current?.cols || 80,
        rows: termRef.current?.rows || 24,
      })
    } else {
      setStatus('connecting')
      gateway.enableReconnect()
      gateway.connect().catch(() => {})
    }
  }, [send])

  return (
    <div className="relative flex flex-col h-full rounded-lg border border-border overflow-hidden bg-[#0a0a0f]">
      {/* Status bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-bg-secondary border-b border-border">
        <div className="flex items-center gap-2">
          <StatusIndicator status={status} />
          <span className="text-xs text-text-secondary font-mono">bash</span>
        </div>
      </div>

      {/* Terminal */}
      <div ref={containerRef} className="flex-1 min-h-0 p-1" />

      {/* Reconnect overlay */}
      {status === 'disconnected' && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg-primary/80 backdrop-blur-sm z-10">
          <button
            onClick={handleReconnect}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-lg',
              'bg-bg-secondary border border-accent-cyan/40 text-accent-cyan',
              'hover:shadow-glow-cyan hover:border-accent-cyan transition-all duration-150',
            )}
          >
            <RotateCcw className="w-4 h-4" />
            <span className="text-sm font-medium">Reconnect</span>
          </button>
        </div>
      )}
    </div>
  )
}

function StatusIndicator({ status }: { status: ConnectionStatus }) {
  const config = {
    connecting: { icon: Loader2, color: 'text-accent-amber', label: 'Connecting', animate: true },
    connected: { icon: Wifi, color: 'text-accent-green', label: 'Connected', animate: false },
    disconnected: { icon: WifiOff, color: 'text-accent-red', label: 'Disconnected', animate: false },
  }[status]

  const Icon = config.icon
  return (
    <div className="flex items-center gap-1.5">
      <Icon className={cn('w-3.5 h-3.5', config.color, config.animate && 'animate-spin')} />
      <span className={cn('text-[10px] font-medium', config.color)}>{config.label}</span>
    </div>
  )
}
