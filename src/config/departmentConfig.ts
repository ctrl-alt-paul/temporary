/**
 * @module config/departmentConfig
 * Department configuration — icons, colours, agent info, and capabilities
 * for the 6 core departments.
 */
import { Package, Palette, Code, TestTube2, Server, Megaphone } from 'lucide-react'

/** Department visual and agent configuration. */
export interface DeptConfig {
  icon: React.ComponentType<{ className?: string }>
  colour: string
  colourHex: string
  bg: string
  iconBg: string
  glow: string
  agentName: string
  agentRole: string
  capabilities: string[]
}

export const DEPT_CONFIG: Record<string, DeptConfig> = {
  product: {
    icon: Package, colour: 'text-accent-purple', colourHex: '#a855f7',
    bg: 'bg-accent-purple/10', iconBg: 'bg-accent-purple',
    glow: 'shadow-[0_0_30px_rgba(168,85,247,0.12)]',
    agentName: 'Product Agent', agentRole: 'Product Lead',
    capabilities: ['Brief analysis & requirements', 'User story breakdown', 'Feature prioritisation', 'Task plan creation', 'Acceptance criteria'],
  },
  design: {
    icon: Palette, colour: 'text-accent-magenta', colourHex: '#ec4899',
    bg: 'bg-accent-magenta/10', iconBg: 'bg-accent-magenta',
    glow: 'shadow-[0_0_30px_rgba(236,72,153,0.12)]',
    agentName: 'Design Agent', agentRole: 'Design Lead',
    capabilities: ['Visual design systems', 'Component design & states', 'Screen layouts & wireframes', 'Responsive specifications', 'Interaction design'],
  },
  engineering: {
    icon: Code, colour: 'text-accent-cyan', colourHex: '#00e5ff',
    bg: 'bg-accent-cyan/10', iconBg: 'bg-accent-cyan',
    glow: 'shadow-[0_0_30px_rgba(0,229,255,0.12)]',
    agentName: 'Engineering Agent', agentRole: 'Tech Lead',
    capabilities: ['Project scaffolding', 'Feature implementation', 'Test writing & verification', 'Architecture documentation', 'Integration & polish'],
  },
  qa: {
    icon: TestTube2, colour: 'text-accent-green', colourHex: '#4ade80',
    bg: 'bg-accent-green/10', iconBg: 'bg-accent-green',
    glow: 'shadow-[0_0_30px_rgba(74,222,128,0.12)]',
    agentName: 'QA Agent', agentRole: 'QA Lead',
    capabilities: ['Functional testing', 'Cross-device verification', 'Edge case testing', 'Performance testing', 'Regression checks'],
  },
  ops: {
    icon: Server, colour: 'text-accent-yellow', colourHex: '#facc15',
    bg: 'bg-accent-yellow/10', iconBg: 'bg-accent-yellow',
    glow: 'shadow-[0_0_30px_rgba(250,204,21,0.12)]',
    agentName: 'Ops Agent', agentRole: 'Ops Lead',
    capabilities: ['Deployment & publishing', 'Service configuration', 'Infrastructure setup', 'Monitoring & alerts', 'DNS & domain management'],
  },
  marketing: {
    icon: Megaphone, colour: 'text-accent-red', colourHex: '#f87171',
    bg: 'bg-accent-red/10', iconBg: 'bg-accent-red',
    glow: 'shadow-[0_0_30px_rgba(248,113,113,0.12)]',
    agentName: 'Marketing Agent', agentRole: 'Marketing Lead',
    capabilities: ['Launch copy & messaging', 'Landing page content', 'Social media strategy', 'Product announcements', 'User acquisition planning'],
  },
}
