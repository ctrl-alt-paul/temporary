import { useState, useRef, useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Calendar,
  LayoutDashboard,
  Activity,
  MessageSquare,
  Layers,
  BrainCircuit,
  FolderKanban,
  FileText,
  Settings,
  ChevronDown,
  Lightbulb,
  Users,
  Wrench,
  BarChart3,
  ListTodo,
  DollarSign,
  Terminal,
  Inbox,
  Radar,
  HardDrive,
  BookOpen,
  Workflow,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Bell } from 'lucide-react'
import { ProposalsBadge } from './ProposalsBadge'
import { DexApprovalsBadge } from './DexApprovalsBadge'

// Dashboard uses /dashboard on mobile so nav can open it; / redirects to /chat on mobile
const navItems = [
  { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { path: '/chat', icon: MessageSquare, label: 'Chat' },
  { path: '/ideas', icon: Lightbulb, label: 'Ideas Lab' },
  { path: '/projects', icon: FolderKanban, label: 'Projects' },
  { path: '/dex', icon: BrainCircuit, label: 'Dex HQ' },
  { path: '/calendar', icon: Calendar, label: 'Calendar' },
  { path: '/proposals', icon: Inbox, label: 'Proposals' },
  { path: '/discover', icon: Radar, label: 'Discovery' },
  { path: '/credits', icon: DollarSign, label: 'Credits' },
  { path: '/cli', icon: Terminal, label: 'CLI' },
  { path: '/devops', icon: Wrench, label: 'DevOps' },
  { path: '/org', icon: Users, label: 'Org Chart' },
  { path: '/tasks', icon: ListTodo, label: 'Tasks' },
  { path: '/activity', icon: Activity, label: 'Activity' },
  { path: '/notifications', icon: Bell, label: 'Notifications' },
  { path: '/sessions', icon: Layers, label: 'Sessions' },
  { path: '/memory', icon: BrainCircuit, label: 'Memory' },
  { path: '/workspace', icon: HardDrive, label: 'Workspace' },
  { path: '/prompts', icon: FileText, label: 'Prompts' },
  { path: '/workflows', icon: Workflow, label: 'Workflows' },
  { path: '/playbooks', icon: BookOpen, label: 'Playbooks' },
  { path: '/analytics', icon: BarChart3, label: 'Analytics' },
  { path: '/settings', icon: Settings, label: 'Settings' },
]

/**
 * Mobile-only top bar: logo + app title; tap opens dropdown with full app nav.
 * Desktop layout uses Sidebar instead.
 */
export function MobileAppBar() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const ref = useRef<HTMLDivElement>(null)

  // Close dropdown when route changes
  useEffect(() => {
    setOpen(false)
  }, [location.pathname])

  // Close on click outside
  useEffect(() => {
    if (!open) return
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [open])

  return (
    <div ref={ref} className="relative flex-shrink-0 z-40">
      <div className="h-14 flex items-center px-4 bg-bg-secondary border-b border-border">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-3 rounded-lg py-2 pr-2 text-left min-h-[44px] min-w-[44px] touch-manipulation"
          aria-expanded={open}
          aria-haspopup="true"
          aria-label={open ? 'Close menu' : 'Open menu'}
        >
          <div className="w-8 h-8 rounded-lg bg-accent-cyan flex items-center justify-center flex-shrink-0">
            <span className="text-bg-primary font-bold text-sm">PS</span>
          </div>
          <span className="font-semibold text-text-primary">Project Studio</span>
          <ChevronDown
            className={cn('w-5 h-5 text-text-tertiary flex-shrink-0 transition-transform', open && 'rotate-180')}
          />
        </button>
      </div>

      {open && (
        <div
          className="absolute top-full left-0 right-0 mt-0 bg-bg-secondary border-b border-border border-t-0 shadow-lg max-h-[70vh] overflow-y-auto"
          role="menu"
        >
          <nav className="py-2">
            {navItems.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-4 py-3 text-sm font-medium transition-colors min-h-[44px] touch-manipulation',
                    'text-text-secondary hover:text-text-primary hover:bg-bg-tertiary',
                    isActive && 'bg-bg-tertiary text-accent-cyan'
                  )
                }
                onClick={() => setOpen(false)}
                role="menuitem"
              >
                <span className="relative flex-shrink-0">
                  <item.icon size={20} />
                  {item.path === '/proposals' && <ProposalsBadge />}
                  {item.path === '/dex' && <DexApprovalsBadge />}
                </span>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      )}
    </div>
  )
}
