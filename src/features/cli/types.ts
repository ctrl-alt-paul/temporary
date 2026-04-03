export interface Command {
  cmd: string
  desc: string
  category: CommandCategory
  tags: string[]
}

export type CommandCategory =
  | 'Setup & Onboarding'
  | 'Gateway'
  | 'Status & Health'
  | 'Config'
  | 'Channels'
  | 'Models'
  | 'Memory'
  | 'Sessions'
  | 'Skills'
  | 'Agents'
  | 'Cron'
  | 'Plugins'
  | 'Hooks'
  | 'Messages'
  | 'Devices'
  | 'Nodes'
  | 'Security'
  | 'Browser'
  | 'Backup'
  | 'Updates'
  | 'Sandbox'
  | 'System'
  | 'Other'

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected'

export interface TerminalMessage {
  type: 'input' | 'resize'
  data?: string
  cols?: number
  rows?: number
}
