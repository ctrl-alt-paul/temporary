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
  textClassName?: string
}

interface SelectProps {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  label?: string
  className?: string
  size?: 'sm' | 'md'
  disabled?: boolean
}

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  label,
  className,
  size = 'md',
  disabled = false,
}: SelectProps) {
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
  const minHeight = size === 'sm' ? 'min-h-[36px]' : 'min-h-[44px]'

  const optionsList = (
    <ul className="max-h-[40vh] overflow-y-auto overscroll-contain">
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
                'w-full text-left px-3 min-h-[44px] flex items-center text-sm cursor-pointer transition-colors',
                opt.value === value
                  ? 'bg-accent-cyan/5'
                  : 'hover:bg-bg-tertiary',
                opt.textClassName ?? (opt.value === value ? 'text-accent-cyan' : 'text-text-primary'),
              )}
            >
              {opt.label}
            </button>
          ))}
        </li>
      ))}
    </ul>
  )

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {label && (
        <label className="text-xs font-medium text-text-secondary mb-1.5 block">{label}</label>
      )}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        disabled={disabled}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-bg-tertiary px-3 text-sm text-left transition-colors cursor-pointer',
          'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
          'disabled:cursor-not-allowed disabled:opacity-50',
          minHeight,
          py,
        )}
      >
        <span className={cn('truncate', selected?.textClassName ?? (selected ? 'text-text-primary' : 'text-text-tertiary'))}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown size={14} className={cn('text-text-tertiary flex-shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <>
          {/* Mobile: bottom sheet overlay */}
          <div className="fixed inset-0 z-50 sm:hidden" onClick={() => setOpen(false)}>
            <div className="absolute inset-0 bg-black/40" />
            <div
              className="absolute inset-x-0 bottom-0 rounded-t-xl border-t border-border bg-bg-secondary shadow-2xl pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-bottom duration-200"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-center pt-2 pb-1">
                <div className="w-8 h-1 rounded-full bg-text-tertiary/40" />
              </div>
              {label && (
                <div className="px-4 pb-2 text-sm font-medium text-text-secondary">{label}</div>
              )}
              {optionsList}
            </div>
          </div>
          {/* Desktop: absolute dropdown */}
          <div className="hidden sm:block absolute z-50 mt-1 w-full rounded-lg border border-border bg-bg-secondary shadow-2xl animate-in fade-in-0 zoom-in-95 duration-100">
            {optionsList}
          </div>
        </>
      )}
    </div>
  )
}
