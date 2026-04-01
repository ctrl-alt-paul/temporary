import { useEffect, useRef, useCallback, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Wifi, WifiOff, Loader2, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ConnectionStatus } from './types'
import '@xterm/xterm/css/xterm.css'

const WS_URL = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/terminal`

const XTERM_THEME = {
  background: '#0a0a0f',
  foreground: '#e8e8f0',
  cursor: '#00f0ff',
  cursorAccent: '#0a0a0f',
  selectionBackground: 'rgba(0, 240, 255, 0.2)',
  black: '#0a0a0f',
  red: '#ff3355',
  green: '#00ff88',
  yellow: '#ffaa00',
  blue: '#4488ff',
  magenta: '#ff00e5',
  cyan: '#00f0ff',
  white: '#e8e8f0',
  brightBlack: '#555570',
  brightRed: '#ff5577',
  brightGreen: '#33ffaa',
  brightYellow: '#ffcc33',
  brightBlue: '#66aaff',
  brightMagenta: '#ff33ee',
  brightCyan: '#33f5ff',
  brightWhite: '#ffffff',
}

export default function TerminalPanel() {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('disconnected')

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN || wsRef.current?.readyState === WebSocket.CONNECTING) return

    setStatus('connecting')
    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setStatus('connected')
      // Send initial size
      const term = termRef.current
      if (term) {
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
      }
    }

    ws.onmessage = (e) => {
      termRef.current?.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data as ArrayBuffer))
    }

    ws.onclose = () => setStatus('disconnected')
    ws.onerror = () => setStatus('disconnected')
  }, [])

  // Initialize terminal
  useEffect(() => {
    if (!containerRef.current) return

    const term = new XTerm({
      theme: XTERM_THEME,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      fontSize: 14,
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

    // Forward input to WS
    term.onData((data) => {
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }))
      }
    })

    term.onBinary((data) => {
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }))
      }
    })

    // Connect WS
    connect()

    // Resize observer
    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
        const ws = wsRef.current
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
        }
      } catch {
        // container not ready
      }
    })
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      wsRef.current?.close()
      wsRef.current = null
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [connect])

  const handleReconnect = useCallback(() => {
    termRef.current?.clear()
    connect()
  }, [connect])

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
