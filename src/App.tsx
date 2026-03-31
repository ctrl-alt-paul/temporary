import { useState, useEffect, useRef } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sidebar, MobileAppBar } from '@/components/layout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { gateway } from '@/services'
import Dashboard from '@/pages/Dashboard'
import Activity from '@/pages/Activity'
import Chat from '@/pages/Chat'
import Sessions from '@/pages/Sessions'
import Memory from '@/pages/Memory'
import Projects from '@/pages/Projects'
import Prompts from '@/pages/Prompts'
import Settings from '@/pages/Settings'
import Analytics from '@/pages/Analytics'
import IdeasLab from '@/pages/IdeasLab'
import OrgChart from '@/pages/OrgChart'
import DevOps from '@/pages/DevOps'
import ProjectDetail from '@/pages/ProjectDetail'
import ProjectChat from '@/pages/ProjectChat'
import Tasks from '@/pages/Tasks'

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState(gateway.status)
  const isDesktop = useIsDesktop()
  const queryClient = useQueryClient()
  const prevConnectedRef = useRef(gateway.connected)

  useEffect(() => {
    // Subscribe to connection status changes
    const unsubscribe = gateway.onStatusChange((status) => {
      setConnectionStatus(status)
      console.log('[App] Gateway status changed:', status)

      // When gateway reconnects (was disconnected, now connected),
      // invalidate all React Query caches so API data refreshes
      const wasConnected = prevConnectedRef.current
      const isNowConnected = status === 'connected'
      if (!wasConnected && isNowConnected) {
        console.log('[App] Gateway reconnected — invalidating all queries')
        queryClient.invalidateQueries()
      }
      prevConnectedRef.current = isNowConnected
    })

    // Initial connection if not connected
    if (!gateway.connected) {
      gateway.connect().catch((err) => {
        console.error('[App] Gateway connection failed:', err)
      })
    }

    // Reconnect when tab becomes visible again (Chrome suspends background tabs)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        gateway.reconnectIfNeeded()
      }
    }

    // Reconnect when network comes back online
    const handleOnline = () => {
      gateway.reconnectIfNeeded()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('online', handleOnline)

    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('online', handleOnline)
    }
  }, [queryClient])

  const isConnected = connectionStatus === 'connected'

  // Desktop: sidebar + main (unchanged). Mobile: column layout with app bar on top.
  return (
    <ErrorBoundary>
      <div className={isDesktop ? 'flex h-full bg-bg-primary' : 'flex flex-col h-full bg-bg-primary'}>
        {isDesktop ? (
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
          />
        ) : (
          <MobileAppBar />
        )}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Connection status bar */}
          <div className="h-8 flex items-center px-4 bg-bg-secondary border-b border-border flex-shrink-0">
            <div className="flex items-center gap-2">
              <div
                className={`w-2 h-2 rounded-full ${
                  isConnected ? 'bg-accent-green' : connectionStatus === 'connecting' ? 'bg-accent-yellow animate-pulse' : 'bg-accent-red'
                }`}
              />
              <span className="text-xs text-text-tertiary">
                {isConnected 
                  ? 'Connected to Gateway' 
                  : connectionStatus === 'connecting' 
                    ? 'Reconnecting...'
                    : connectionStatus === 'error'
                      ? 'Connection lost — retrying...'
                      : 'Disconnected'}
              </span>
            </div>
          </div>

          <Routes>
            <Route path="/" element={isDesktop ? <Dashboard /> : <Navigate to="/chat" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/ideas" element={<IdeasLab />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/org" element={<OrgChart />} />
            <Route path="/devops" element={<DevOps />} />
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route path="/projects/:id/chat" element={<ProjectChat />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/memory" element={<Memory />} />
            <Route path="/prompts" element={<Prompts />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/analytics" element={<Analytics />} />
          </Routes>
        </main>
      </div>
    </ErrorBoundary>
  )
}
