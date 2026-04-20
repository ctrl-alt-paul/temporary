/**
 * Dex Settings page — 10-tab configuration surface for all Dex behaviour.
 * Vertical sidebar tabs on desktop, horizontal scroll on mobile.
 * Route: /dex/settings. Accessed via gear icon in pulse strip.
 * Spec: docs/dex/02-dex-hq-ui-spec.md §9, docs/dex/10c-settings-page.md
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Settings, Users, FolderOpen, ShieldAlert, Wallet,
  Bell, Route, Activity, Brain, Smile, FileText,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { useDexSettings } from '@/features/dex/hooks/useDexSettings'
import { GeneralTab } from '@/features/dex/settings/GeneralTab'
import { AgentsTab } from '@/features/dex/settings/AgentsTab'
import { ProjectsTab } from '@/features/dex/settings/ProjectsTab'
import { DangerZoneTab } from '@/features/dex/settings/DangerZoneTab'
import { BudgetTab } from '@/features/dex/settings/BudgetTab'
import { NotificationsTab } from '@/features/dex/settings/NotificationsTab'
import { EscalationTab } from '@/features/dex/settings/EscalationTab'
import { HeartbeatTab } from '@/features/dex/settings/HeartbeatTab'
import { MemoryTab } from '@/features/dex/settings/MemoryTab'
import { PersonalityTab } from '@/features/dex/settings/PersonalityTab'
import { PersonasAndPromptsTab } from '@/features/dex/settings/PersonasAndPromptsTab'

const TABS = [
  { id: 'general', label: 'General', icon: Settings, description: 'Defaults, timezone, concurrency' },
  { id: 'agents', label: 'Agents', icon: Users, description: 'Tier ladders, models, concurrency' },
  { id: 'projects', label: 'Projects', icon: FolderOpen, description: 'Per-project autonomy, authority, scheduling' },
  { id: 'danger-zone', label: 'Danger Zone', icon: ShieldAlert, description: 'Autonomous action permissions' },
  { id: 'budget', label: 'Budget', icon: Wallet, description: 'Spend caps, thresholds, gates' },
  { id: 'notifications', label: 'Notifications', icon: Bell, description: 'Telegram, digest, channels' },
  { id: 'escalation', label: 'Escalation', icon: Route, description: 'Severity → channel routing' },
  { id: 'heartbeat', label: 'Heartbeat', icon: Activity, description: 'Monitoring intervals' },
  { id: 'memory', label: 'Memory', icon: Brain, description: 'Retention, compaction, summarisation' },
  { id: 'personality', label: 'Personality', icon: Smile, description: 'Tone, verbosity, proactiveness' },
  { id: 'persona', label: 'Personas & Prompts', icon: FileText, description: 'Dex + specialist personas and task-type prompts' },
] as const

export default function DexSettingsPage() {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const [activeTab, setActiveTab] = useState('general')
  const dexSettings = useDexSettings()

  const activeTabDef = TABS.find(t => t.id === activeTab) ?? TABS[0]

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-bg-secondary shrink-0">
        <button
          type="button"
          onClick={() => navigate('/dex')}
          className="p-1 text-text-tertiary hover:text-text-primary transition-colors"
          title="Back to Dex HQ"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-sm font-semibold text-text-primary">Dex Settings</h1>
          <p className="text-xs text-text-tertiary">Configure how Dex operates across all projects</p>
        </div>
      </div>

      {isDesktop ? (
        /* Desktop: vertical sidebar tabs + content */
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Tab sidebar */}
          <nav className="w-56 shrink-0 border-r border-border bg-bg-secondary overflow-y-auto py-2">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'w-full flex items-start gap-3 px-4 py-2.5 text-left transition-colors',
                  activeTab === tab.id
                    ? 'bg-bg-tertiary text-accent-cyan border-l-2 border-accent-cyan'
                    : 'text-text-secondary hover:bg-bg-tertiary/50 hover:text-text-primary border-l-2 border-transparent'
                )}
              >
                <tab.icon className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-medium">{tab.label}</p>
                  <p className="text-[10px] text-text-tertiary mt-0.5 leading-tight">{tab.description}</p>
                </div>
              </button>
            ))}
          </nav>

          {/* Tab content */}
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-2xl px-6 py-5">
              <div className="mb-5">
                <h2 className="text-base font-semibold text-text-primary flex items-center gap-2">
                  <activeTabDef.icon className="w-4.5 h-4.5" />
                  {activeTabDef.label}
                </h2>
                <p className="text-xs text-text-tertiary mt-1">{activeTabDef.description}</p>
              </div>
              <TabContent tab={activeTab} settings={dexSettings} />
            </div>
          </div>
        </div>
      ) : (
        /* Mobile: horizontal scrollable tabs + content */
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="shrink-0 border-b border-border bg-bg-secondary overflow-x-auto">
            <div className="flex gap-1 px-3 py-2 min-w-max">
              {TABS.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors',
                    activeTab === tab.id
                      ? 'bg-accent-cyan/10 text-accent-cyan'
                      : 'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary'
                  )}
                >
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <TabContent tab={activeTab} settings={dexSettings} />
          </div>
        </div>
      )}
    </div>
  )
}

/** Route tab ID to its component. */
function TabContent({ tab, settings }: { tab: string; settings: ReturnType<typeof useDexSettings> }) {
  switch (tab) {
    case 'general': return <GeneralTab settings={settings} />
    case 'agents': return <AgentsTab settings={settings} />
    case 'projects': return <ProjectsTab settings={settings} />
    case 'danger-zone': return <DangerZoneTab settings={settings} />
    case 'budget': return <BudgetTab settings={settings} />
    case 'notifications': return <NotificationsTab settings={settings} />
    case 'escalation': return <EscalationTab settings={settings} />
    case 'heartbeat': return <HeartbeatTab settings={settings} />
    case 'memory': return <MemoryTab settings={settings} />
    case 'personality': return <PersonalityTab settings={settings} />
    case 'persona': return <PersonasAndPromptsTab settings={settings} />
    default: return null
  }
}
