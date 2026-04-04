/**
 * Select — custom dark-themed dropdown replacing native <select>.
 * Built with div/button/ul to avoid OS-level rendering issues.
 */
import { useState, useRef, useEffect } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SelectOption {
  value: string
  label: string
  group?: string
}

interface SelectProps {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  label?: string
  className?: string
  size?: 'sm' | 'md'
}

export function Select({ value, onChange, options, placeholder = 'Select...', label, className, size = 'md' }: SelectProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const selected = options.find(o => o.value === value)

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open])

  // Group options
  const groups = new Map<string, SelectOption[]>()
  for (const opt of options) {
    const g = opt.group ?? ''
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(opt)
  }

  const py = size === 'sm' ? 'py-1.5' : 'py-2'

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {label && (
        <label className="text-xs font-medium text-text-secondary mb-1.5 block">{label}</label>
      )}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-bg-tertiary px-3 text-sm text-left transition-colors cursor-pointer',
          'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
          py,
          selected ? 'text-text-primary' : 'text-text-tertiary',
        )}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <ChevronDown size={14} className={cn('text-text-tertiary flex-shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <ul className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto rounded-lg border border-border bg-bg-secondary shadow-2xl animate-in fade-in-0 zoom-in-95 duration-100">
          {[...groups.entries()].map(([groupName, groupOpts]) => (
            <li key={groupName}>
              {groupName && (
                <div className="text-xs text-text-tertiary uppercase tracking-wider px-3 pt-3 pb-1 font-medium">
                  {groupName}
                </div>
              )}
              {groupOpts.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { onChange(opt.value); setOpen(false) }}
                  className={cn(
                    'w-full text-left px-3 py-2 text-sm cursor-pointer transition-colors',
                    opt.value === value
                      ? 'text-accent-cyan bg-accent-cyan/5'
                      : 'text-text-primary hover:bg-bg-tertiary',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
