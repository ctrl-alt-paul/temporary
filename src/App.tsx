import { useState, useEffect, useRef } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sidebar, MobileAppBar } from '@/components/layout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { StatusBar } from '@/components/StatusBar'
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
import Credits from '@/pages/Credits'
import CliTerminal from '@/pages/CliTerminal'

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const isDesktop = useIsDesktop()
  const queryClient = useQueryClient()
  const prevConnectedRef = useRef(gateway.connected)

  useEffect(() => {
    const unsubscribe = gateway.onStatusChange((status) => {
      const was = prevConnectedRef.current
      const now = status === 'connected'
      if (!was && now) queryClient.invalidateQueries()
      prevConnectedRef.current = now
    })
    if (!gateway.connected) gateway.connect().catch(() => {})
    const onVis = () => { if (document.visibilityState === 'visible') gateway.reconnectIfNeeded() }
    const onNet = () => gateway.reconnectIfNeeded()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onNet)
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', onNet) }
  }, [queryClient])

  return (
    <ErrorBoundary>
      <div className={isDesktop ? 'flex h-full bg-bg-primary' : 'flex flex-col h-full bg-bg-primary'}>
        {isDesktop ? <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} /> : <MobileAppBar />}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          <StatusBar />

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
            <Route path="/credits" element={<Credits />} />
            <Route path="/cli" element={<CliTerminal />} />
          </Routes>
        </main>
      </div>
    </ErrorBoundary>
  )
}
