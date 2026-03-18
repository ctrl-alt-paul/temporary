import { useState, useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import { Sidebar } from '@/components/layout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { gateway } from '@/services'
import Dashboard from '@/pages/Dashboard'
import Activity from '@/pages/Activity'
import Chat from '@/pages/Chat'
import Sessions from '@/pages/Sessions'
import Memory from '@/pages/Memory'
import Projects from '@/pages/Projects'
import Settings from '@/pages/Settings'

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState(gateway.status)

  useEffect(() => {
    // Subscribe to connection status changes
    const unsubscribe = gateway.onStatusChange((status) => {
      setConnectionStatus(status)
      console.log('[App] Gateway status changed:', status)
    })

    // Initial connection if not connected
    if (!gateway.connected) {
      gateway.connect().catch((err) => {
        console.error('[App] Gateway connection failed:', err)
      })
    }

    return () => {
      unsubscribe()
    }
  }, [])

  const isConnected = connectionStatus === 'connected'

  return (
    <ErrorBoundary>
      <div className="flex h-full bg-bg-primary">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        />
        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Connection status bar */}
          <div className="h-8 flex items-center px-4 bg-bg-secondary border-b border-border">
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
                    ? 'Connecting...'
                    : connectionStatus === 'error'
                      ? 'Connection Error'
                      : 'Disconnected'}
              </span>
            </div>
          </div>

          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="/memory" element={<Memory />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
      </div>
    </ErrorBoundary>
  )
}
