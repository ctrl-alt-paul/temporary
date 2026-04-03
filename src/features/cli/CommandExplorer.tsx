import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, X, Copy, Check, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui'
import { categories, filterCommands } from './commandData'
import type { Command } from './types'

const COPY_FEEDBACK_MS = 1500

const categoryColors: Record<string, string> = {
  'Setup & Onboarding': 'cyan',
  'Gateway': 'green',
  'Status & Health': 'amber',
  'Config': 'purple',
  'Channels': 'magenta',
  'Models': 'blue',
  'Memory': 'cyan',
  'Sessions': 'green',
  'Skills': 'amber',
  'Agents': 'purple',
  'Cron': 'magenta',
  'Plugins': 'blue',
  'Hooks': 'cyan',
  'Messages': 'green',
  'Devices': 'amber',
  'Nodes': 'purple',
  'Security': 'red',
  'Browser': 'magenta',
  'Backup': 'blue',
  'Updates': 'cyan',
  'Sandbox': 'green',
  'System': 'amber',
  'Other': 'purple',
}

function getBadgeVariant(category: string) {
  return (categoryColors[category] ?? 'default') as import('@/components/ui/Badge').BadgeVariant
}

export default function CommandExplorer() {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const searchRef = useRef<HTMLInputElement>(null)
  const cardRefs = useRef<Map<number, HTMLButtonElement>>(new Map())

  const filtered = useMemo(() => filterCommands(search, activeCategory), [search, activeCategory])

  const grouped = useMemo(() => {
    if (activeCategory) return null
    const map = new Map<string, Command[]>()
    for (const cmd of filtered) {
      const list = map.get(cmd.category) ?? []
      list.push(cmd)
      map.set(cmd.category, list)
    }
    return map
  }, [filtered, activeCategory])

  const flatList = useMemo(() => {
    if (activeCategory) return filtered
    const result: Command[] = []
    grouped?.forEach((cmds) => result.push(...cmds))
    return result
  }, [filtered, grouped, activeCategory])

  const copyCommand = useCallback((cmd: string) => {
    navigator.clipboard.writeText(cmd)
    setCopiedCmd(cmd)
    setTimeout(() => setCopiedCmd(null), COPY_FEEDBACK_MS)
  }, [])

  // Keyboard shortcut to focus search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Arrow key navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        const next = Math.min(focusedIndex + 1, flatList.length - 1)
        setFocusedIndex(next)
        cardRefs.current.get(next)?.focus()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        const prev = Math.max(focusedIndex - 1, 0)
        setFocusedIndex(prev)
        cardRefs.current.get(prev)?.focus()
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < flatList.length) {
        e.preventDefault()
        copyCommand(flatList[focusedIndex].cmd)
      }
    },
    [focusedIndex, flatList, copyCommand],
  )

  const setCardRef = useCallback((index: number, el: HTMLButtonElement | null) => {
    if (el) cardRefs.current.set(index, el)
    else cardRefs.current.delete(index)
  }, [])

  return (
    <div className="flex flex-col gap-4 h-full" onKeyDown={handleKeyDown}>
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-tertiary pointer-events-none" />
        <input
          ref={searchRef}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setFocusedIndex(-1) }}
          placeholder="Search commands..."
          className={cn(
            'w-full h-11 pl-10 pr-20 rounded-lg bg-bg-tertiary border border-border',
            'text-text-primary placeholder:text-text-tertiary font-mono text-sm',
            'focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan',
            'transition-all duration-150',
          )}
        />
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
          {search && (
            <button
              onClick={() => { setSearch(''); setFocusedIndex(-1) }}
              className="text-text-tertiary hover:text-text-secondary transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-bg-secondary border border-border text-[10px] text-text-tertiary font-mono">
            {navigator.platform?.includes('Mac') ? '\u2318' : 'Ctrl'}K
          </kbd>
        </div>
      </div>

      {/* Category pills */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        <CategoryPill active={!activeCategory} onClick={() => { setActiveCategory(null); setFocusedIndex(-1) }}>
          All
        </CategoryPill>
        {categories.map((cat) => (
          <CategoryPill
            key={cat}
            active={activeCategory === cat}
            onClick={() => { setActiveCategory(activeCategory === cat ? null : cat); setFocusedIndex(-1) }}
          >
            {cat}
          </CategoryPill>
        ))}
      </div>

      {/* Stats */}
      <div className="text-xs text-text-tertiary flex items-center gap-2">
        <span className="text-accent-cyan font-mono">{filtered.length}</span>
        <span>command{filtered.length !== 1 ? 's' : ''}</span>
        {search && <span>matching &ldquo;{search}&rdquo;</span>}
        {activeCategory && (
          <>
            <ChevronRight className="w-3 h-3" />
            <span>{activeCategory}</span>
          </>
        )}
      </div>

      {/* Command list */}
      <div className="flex-1 overflow-auto space-y-6 min-h-0">
        {filtered.length === 0 ? (
          <EmptyState search={search} />
        ) : grouped && !activeCategory ? (
          Array.from(grouped.entries()).map(([category, cmds]) => {
            const startIdx = flatList.indexOf(cmds[0])
            return (
              <CategorySection key={category} title={category}>
                {cmds.map((cmd, i) => (
                  <CommandCard
                    key={cmd.cmd}
                    command={cmd}
                    copied={copiedCmd === cmd.cmd}
                    focused={focusedIndex === startIdx + i}
                    onCopy={() => copyCommand(cmd.cmd)}
                    ref={(el) => setCardRef(startIdx + i, el)}
                  />
                ))}
              </CategorySection>
            )
          })
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <AnimatePresence mode="popLayout">
              {filtered.map((cmd, i) => (
                <CommandCard
                  key={cmd.cmd}
                  command={cmd}
                  copied={copiedCmd === cmd.cmd}
                  focused={focusedIndex === i}
                  onCopy={() => copyCommand(cmd.cmd)}
                  ref={(el) => setCardRef(i, el)}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Sub-components ──

function CategoryPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'shrink-0 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-150',
        active
          ? 'bg-accent-cyan/15 text-accent-cyan border border-accent-cyan/40 shadow-glow-cyan'
          : 'bg-bg-tertiary text-text-secondary border border-border hover:text-text-primary hover:border-border',
      )}
    >
      {children}
    </button>
  )
}

function CategorySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <h3 className="text-sm font-semibold text-text-primary whitespace-nowrap">{title}</h3>
        <div className="flex-1 h-px bg-gradient-to-r from-border to-transparent" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {children}
      </div>
    </div>
  )
}

interface CommandCardProps {
  command: Command
  copied: boolean
  focused: boolean
  onCopy: () => void
}

import { forwardRef } from 'react'

const CommandCard = forwardRef<HTMLButtonElement, CommandCardProps>(
  function CommandCard({ command, copied, focused, onCopy }, ref) {
    return (
      <motion.button
        ref={ref}
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.15 }}
        onClick={onCopy}
        className={cn(
          'group relative w-full text-left p-3 rounded-lg border transition-all duration-150',
          'bg-bg-secondary border-border',
          'hover:border-accent-cyan/30 hover:shadow-glow-cyan hover:-translate-y-0.5',
          'focus:outline-none focus:border-accent-cyan/50 focus:shadow-glow-cyan',
          focused && 'border-accent-cyan/50 shadow-glow-cyan',
          copied && 'border-accent-green/50 shadow-glow-green',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <code className="text-sm font-mono text-accent-green leading-relaxed break-all">
            {command.cmd}
          </code>
          <span
            className={cn(
              'shrink-0 flex items-center gap-1 text-xs transition-all duration-150',
              copied ? 'text-accent-green' : 'text-text-tertiary opacity-0 group-hover:opacity-100',
            )}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-text-secondary leading-relaxed">{command.desc}</p>
        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
          <Badge variant={getBadgeVariant(command.category)} className="text-[10px]">
            {command.category}
          </Badge>
          {command.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="px-1.5 py-0.5 rounded bg-bg-tertiary text-[10px] text-text-tertiary font-mono">
              {tag}
            </span>
          ))}
        </div>
      </motion.button>
    )
  },
)

function EmptyState({ search }: { search: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Search className="w-10 h-10 text-text-tertiary mb-3" />
      <p className="text-text-secondary text-sm">No commands match &ldquo;{search}&rdquo;</p>
      <p className="text-text-tertiary text-xs mt-1">Try a different search term or clear filters</p>
    </div>
  )
}
