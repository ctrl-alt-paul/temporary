/**
 * Dashboard — tab container for CEO and System dashboards.
 * @module pages/Dashboard
 */
import { useState } from 'react'
import { PageContainer, PageHeader } from '@/components/layout'
import { CEODashboard } from '@/components/dashboard/CEODashboard'
import { SystemDashboard } from '@/components/dashboard/SystemDashboard'

export default function Dashboard() {
  const [tab, setTab] = useState<'ceo' | 'system'>('ceo')

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description={tab === 'ceo' ? 'CEO command centre' : 'Gateway health, agents, and system logs'}
      />

      {/* Tab bar */}
      <div className="flex gap-1 mb-6 bg-bg-tertiary rounded-lg p-1 w-fit">
        <button
          onClick={() => setTab('ceo')}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === 'ceo'
              ? 'bg-bg-secondary text-accent-cyan shadow-sm'
              : 'text-text-tertiary hover:text-text-primary'
          }`}
        >
          CEO
        </button>
        <button
          onClick={() => setTab('system')}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            tab === 'system'
              ? 'bg-bg-secondary text-accent-cyan shadow-sm'
              : 'text-text-tertiary hover:text-text-primary'
          }`}
        >
          System
        </button>
      </div>

      {tab === 'ceo' ? <CEODashboard /> : <SystemDashboard />}
    </PageContainer>
  )
}
