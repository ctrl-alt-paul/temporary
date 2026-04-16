import { useState, useEffect, useRef } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sidebar, MobileAppBar } from '@/components/layout'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { StatusBar } from '@/features/status-bar'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { gateway } from '@/services'
import { NotificationToast } from '@/components/ui/NotificationToast'
import { useNotificationContext } from '@/contexts/NotificationContext'
import DashboardPage from '@/features/dashboard/DashboardPage'
import ActivityPage from '@/features/activity/ActivityPage'
import NotificationCenterPage from '@/features/notifications/NotificationCenterPage'
import ChatPage from '@/features/chat/ChatPage'
import SessionsPage from '@/features/sessions/SessionsPage'
import MemoryPage from '@/features/memory/MemoryPage'
import ProjectsPage from '@/features/project/ProjectsPage'
import PromptsPage from '@/features/prompts/PromptsPage'
import SettingsPage from '@/features/settings/SettingsPage'
import AnalyticsPage from '@/features/analytics/AnalyticsPage'
import IdeasLabPage from '@/features/ideas/IdeasLabPage'
import OrgChartPage from '@/features/org-chart/OrgChartPage'
import DevOpsPage from '@/features/devops/DevOpsPage'
import ProjectDetailPage from '@/features/project/ProjectDetailPage'
import ProjectChatPage from '@/features/project/ProjectChatPage'
import TasksPage from '@/features/tasks/TasksPage'
import CreditsPage from '@/features/credits/CreditsPage'
import CliTerminalPage from '@/features/cli/CliTerminalPage'
import ProposalsPage from '@/features/proposals/ProposalsPage'
import DiscoverPage from '@/features/discover/DiscoverPage'
import CalendarPage from '@/features/calendar/CalendarPage'
import WorkspaceBrowserPage from '@/features/workspace/WorkspaceBrowserPage'
import PlaybooksLibraryPage from '@/features/playbooks/PlaybooksLibraryPage'
import DefinitionDetailPage from '@/features/playbooks/DefinitionDetailPage'
import WorkflowsLibraryPage from '@/features/workflows/WorkflowsLibraryPage'
import WorkflowDetailPage from '@/features/workflows/WorkflowDetailPage'
import DexHqPage from '@/features/dex/DexHqPage'
import DexSettingsPage from '@/features/dex/DexSettingsPage'

export default function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const isDesktop = useIsDesktop()
  const queryClient = useQueryClient()
  const prevConnectedRef = useRef(gateway.connected)
  const notif = useNotificationContext()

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
      <NotificationToast notifications={notif.notifications} onMarkRead={notif.markRead} />
      <div className={isDesktop ? 'flex h-full bg-bg-primary' : 'flex flex-col h-full bg-bg-primary'}>
        {isDesktop ? <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} /> : <MobileAppBar />}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          <StatusBar />

          <Routes>
            <Route path="/" element={isDesktop ? <DashboardPage /> : <Navigate to="/chat" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/ideas" element={<IdeasLabPage />} />
            <Route path="/proposals" element={<ProposalsPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/org" element={<OrgChartPage />} />
            <Route path="/devops" element={<DevOpsPage />} />
            <Route path="/projects/:id" element={<ProjectDetailPage />} />
            <Route path="/projects/:id/chat" element={<ProjectChatPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/notifications" element={<NotificationCenterPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/memory" element={<MemoryPage />} />
            <Route path="/prompts" element={<PromptsPage />} />
            <Route path="/workflows" element={<WorkflowsLibraryPage />} />
            <Route path="/workflows/:id" element={<WorkflowDetailPage />} />
            <Route path="/playbooks" element={<PlaybooksLibraryPage />} />
            <Route path="/playbooks/:id" element={<DefinitionDetailPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/credits" element={<CreditsPage />} />
            <Route path="/workspace" element={<WorkspaceBrowserPage />} />
            <Route path="/cli" element={<CliTerminalPage />} />
            <Route path="/dex" element={<DexHqPage />} />
            <Route path="/dex/settings" element={<DexSettingsPage />} />
          </Routes>
        </main>
      </div>
    </ErrorBoundary>
  )
}
