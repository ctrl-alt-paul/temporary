import { NavLink } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  LayoutDashboard,
  Activity,
  Bell,
  MessageSquare,
  Layers,
  BrainCircuit,
  FolderKanban,
  FileText,
  ChevronLeft,
  ChevronRight,
  Settings,
  Lightbulb,
  Users,
  Wrench,
  ListTodo,
  BarChart3,
  DollarSign,
  Terminal,
  Inbox,
  Radar,
  Calendar,
  HardDrive,
  BookOpen,
  Workflow,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ProposalsBadge } from './ProposalsBadge'
import { DexApprovalsBadge } from './DexApprovalsBadge'

const navItems = [
  { path: '/', icon: LayoutDashboard, label: 'Dashboard' },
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

interface SidebarProps {
  collapsed?: boolean
  onToggle?: () => void
}

export function Sidebar({ collapsed = false, onToggle }: SidebarProps) {
  return (
    <motion.aside
      className="flex flex-col h-full bg-bg-secondary border-r border-border"
      animate={{ width: collapsed ? 64 : 200 }}
      transition={{ duration: 0.2 }}
    >
      {/* Logo */}
      <div className="flex items-center h-14 px-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-cyan flex items-center justify-center">
            <span className="text-bg-primary font-bold text-sm">PS</span>
          </div>
          {!collapsed && (
            <motion.span
              className="font-semibold text-text-primary"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.1 }}
            >
              Project Studio
            </motion.span>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-4 px-2 space-y-1">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors',
                'text-text-secondary hover:text-text-primary hover:bg-bg-tertiary',
                isActive && 'bg-bg-tertiary text-accent-cyan'
              )
            }
          >
            <span className="relative flex-shrink-0 overflow-visible">
              <item.icon size={20} />
              {item.path === '/proposals' && <ProposalsBadge />}
              {item.path === '/dex' && <DexApprovalsBadge />}
            </span>
            {!collapsed && (
              <motion.span
                className="text-sm font-medium"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.1 }}
              >
                {item.label}
              </motion.span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className="p-2 border-t border-border">
        <button
          onClick={onToggle}
          className={cn(
            'flex items-center gap-3 w-full px-3 py-2.5 rounded-lg',
            'text-text-tertiary hover:text-text-secondary hover:bg-bg-tertiary transition-colors'
          )}
        >
          {collapsed ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
          {!collapsed && <span className="text-sm">Collapse</span>}
        </button>
      </div>
    </motion.aside>
  )
}
