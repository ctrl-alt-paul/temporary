import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { NotificationProvider } from '@/contexts/NotificationContext'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30000,
      refetchOnWindowFocus: false,
      // Retry failed API requests (e.g. 502 during server restart)
      retry: (failureCount, error) => {
        if (failureCount >= 3) return false
        // Retry on network errors and 502/503/504 (server restarting)
        const msg = String((error as any)?.message ?? '').toLowerCase()
        if (msg.includes('fetch') || msg.includes('network') || msg.includes('502') || msg.includes('503') || msg.includes('504')) {
          return true
        }
        const status = (error as any)?.status
        if (status === 502 || status === 503 || status === 504) return true
        return failureCount < 1 // retry once for any other transient error
      },
      retryDelay: (attempt) => Math.min(1000 * Math.pow(2, attempt), 10000),
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <NotificationProvider>
        <App />
      </NotificationProvider>
    </BrowserRouter>
  </QueryClientProvider>
)
