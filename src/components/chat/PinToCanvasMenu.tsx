// Shared context menu for pinning chat messages to canvas sections.
// Used by both ProjectChat and IdeasLab pages.

import { useEffect, useRef } from 'react'
import { Pin } from 'lucide-react'

interface PinToCanvasMenuProps {
  x: number
  y: number
  sections: readonly string[]
  labels: Record<string, string>
  onPin: (section: string) => void
  onClose: () => void
}

/**
 * Fixed-position dropdown listing canvas sections to pin content into.
 * Closes on click-outside via ref-based detection.
 */
export function PinToCanvasMenu({ x, y, sections, labels, onPin, onClose }: PinToCanvasMenuProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  return (
    <div
      ref={ref}
      className="fixed z-50 bg-bg-secondary border border-border rounded-lg shadow-xl py-1 min-w-[180px] animate-fade-in"
      style={{ left: Math.min(x, window.innerWidth - 200), top: Math.min(y, window.innerHeight - 400) }}
    >
      <div className="px-3 py-1.5 text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
        Pin to Canvas
      </div>
      {sections.map(section => (
        <button
          key={section}
          onClick={() => { onPin(section); onClose() }}
          className="flex items-center gap-2 w-full px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors text-left"
        >
          <Pin className="w-3 h-3 text-accent-cyan shrink-0" />
          {labels[section]}
        </button>
      ))}
    </div>
  )
}
