import { useState, useRef } from 'react'
import { motion } from 'framer-motion'
import { Terminal, BookOpen, ScrollText } from 'lucide-react'
import { PageContainer, PageHeader } from '@/components/layout'
import { cn } from '@/lib/utils'
import TerminalPanel from '@/components/cli/TerminalPanel'
import CommandExplorer from '@/components/cli/CommandExplorer'
import LogsPanel from '@/components/cli/LogsPanel'

type Tab = 'terminal' | 'commands' | 'logs'

const tabs: { id: Tab; label: string; icon: typeof Terminal }[] = [
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'commands', label: 'Commands', icon: BookOpen },
  { id: 'logs', label: 'PS Logs', icon: ScrollText },
]

export default function CliTerminal() {
  const [activeTab, setActiveTab] = useState<Tab>('terminal')
  const tabRefs = useRef<Map<Tab, HTMLButtonElement>>(new Map())

  return (
    <PageContainer className="flex flex-col h-full overflow-hidden">
      <PageHeader title="CLI" description="Terminal, command reference & service logs" />

      {/* Tab bar */}
      <div className="relative flex gap-1 mb-4 border-b border-border">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              ref={(el) => { if (el) tabRefs.current.set(tab.id, el) }}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'relative flex items-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors duration-150',
                isActive ? 'text-accent-cyan' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
              {isActive && (
                <motion.div
                  layoutId="cli-tab-indicator"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent-cyan shadow-glow-cyan"
                  transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* Content — all panels stay mounted, hidden via CSS to preserve state */}
      <div className="flex-1 min-h-0">
        <div className={cn('h-full', activeTab !== 'terminal' && 'hidden')}>
          <TerminalPanel />
        </div>
        <div className={cn('h-full', activeTab !== 'commands' && 'hidden')}>
          <CommandExplorer />
        </div>
        <div className={cn('h-full', activeTab !== 'logs' && 'hidden')}>
          <LogsPanel active={activeTab === 'logs'} />
        </div>
      </div>
    </PageContainer>
  )
}
