import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, Button, Input, Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui'
import { Settings, Server, Globe, RefreshCw, Wifi, WifiOff, Cpu, BrainCircuit } from 'lucide-react'
import { gateway } from '@/services/GatewayService'
import { getAppState, putAppState } from '@/services/AppStateService'
import LMStudioSettingsTab from './LMStudioSettingsTab'
import OllamaSettingsTab from './ollama/OllamaSettingsTab'

const DEFAULT_GATEWAY_URL = 'ws://127.0.0.1:18789'
const DEFAULT_TOKEN = '336c8bc3f58170117d76c5dd9b091f2cb2f80245c06bc194'

export default function SettingsPage() {
  const navigate = useNavigate()
  const [gatewayUrl, setGatewayUrl] = useState(DEFAULT_GATEWAY_URL)
  const [token, setToken] = useState(DEFAULT_TOKEN)
  const [connectionStatus, setConnectionStatus] = useState(gateway.status)
  const [isReconnecting, setIsReconnecting] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)

  // Load settings from server app-state
  useEffect(() => {
    getAppState()
      .then((state) => {
        setGatewayUrl(state.gatewayUrl || DEFAULT_GATEWAY_URL)
        setToken(state.token || DEFAULT_TOKEN)
      })
      .catch(() => {})
  }, [])

  // Subscribe to gateway status changes
  useEffect(() => {
    const unsubscribe = gateway.onStatusChange((status) => {
      setConnectionStatus(status)
    })
    return () => unsubscribe()
  }, [])

  const handleSave = useCallback(async () => {
    const url = gatewayUrl.trim() || DEFAULT_GATEWAY_URL
    const savedToken = token.trim() || DEFAULT_TOKEN

    try {
      await putAppState({ gatewayUrl: url, token: savedToken })
    } catch (err) {
      console.error('[Settings] Failed to save app-state:', err)
    }

    setSaveMessage('Settings saved!')
    setTimeout(() => setSaveMessage(null), 2000)
    setIsReconnecting(true)

    gateway.disconnect()
    await new Promise((resolve) => setTimeout(resolve, 300))

    try {
      await gateway.connect({ gatewayUrl: url, token: savedToken })
    } catch (err) {
      console.error('[Settings] Reconnect failed:', err)
    }
    setIsReconnecting(false)
  }, [gatewayUrl, token])

  const handleReconnect = useCallback(async () => {
    setIsReconnecting(true)
    gateway.disconnect()
    await new Promise((resolve) => setTimeout(resolve, 300))
    try {
      await gateway.connect()
    } catch (err) {
      console.error('[Settings] Reconnect failed:', err)
    }
    setIsReconnecting(false)
  }, [])

  const handleTestConnection = useCallback(async () => {
    setConnectionStatus('connecting')
    try {
      await gateway.connect()
    } catch {
      // Status will be updated via subscription
    }
  }, [])

  const statusConfig = {
    connected: { color: 'bg-accent-green', text: 'Connected' },
    disconnected: { color: 'bg-accent-red', text: 'Disconnected' },
    connecting: { color: 'bg-accent-yellow', text: 'Connecting...' },
    error: { color: 'bg-accent-red', text: 'Error' },
  }

  const status = statusConfig[connectionStatus] || statusConfig.disconnected

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        description="Configure Project Studio"
      />

      <Tabs defaultValue="general" className="space-y-6">
        <TabsList>
          <TabsTrigger value="general">
            <span className="flex items-center gap-1.5">
              <Settings className="w-3.5 h-3.5" />
              General
            </span>
          </TabsTrigger>
          <TabsTrigger value="lm-studio">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              LM Studio
            </span>
          </TabsTrigger>
          <TabsTrigger value="ollama">
            <span className="flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" />
              Ollama
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <div className="space-y-6 max-w-2xl">
            {/* Connection Status */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Server className="w-4 h-4" />
                  Connection Status
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-bg-tertiary rounded-lg">
                  <div className="flex items-center gap-3">
                    {connectionStatus === 'connected' ? (
                      <Wifi className="w-5 h-5 text-accent-green" />
                    ) : connectionStatus === 'connecting' ? (
                      <RefreshCw className="w-5 h-5 text-accent-yellow animate-spin" />
                    ) : (
                      <WifiOff className="w-5 h-5 text-accent-red" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-text-primary">{status.text}</p>
                      <p className="text-xs text-text-tertiary">{gatewayUrl}</p>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleReconnect}
                    disabled={isReconnecting}
                  >
                    <RefreshCw className={`w-4 h-4 ${isReconnecting ? 'animate-spin' : ''}`} />
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-bg-tertiary rounded-lg">
                    <p className="text-xs text-text-tertiary mb-1">Protocol</p>
                    <p className="text-sm text-text-primary">WebSocket (RPC)</p>
                  </div>
                  <div className="p-3 bg-bg-tertiary rounded-lg">
                    <p className="text-xs text-text-tertiary mb-1">Mode</p>
                    <p className="text-sm text-text-primary">Project Studio</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Gateway Configuration */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Globe className="w-4 h-4" />
                  Gateway Configuration
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Input
                  label="Gateway URL"
                  value={gatewayUrl}
                  onChange={(e) => setGatewayUrl(e.target.value)}
                  placeholder="wss://... or ws://..."
                  title={typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'Use wss:// for remote gateways (ws:// is auto-upgraded when this page is HTTPS)' : undefined}
                />
                <Input
                  label="Token"
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Enter token"
                />
                <div className="flex gap-2 items-center">
                  <Button variant="primary" size="sm" onClick={handleSave}>
                    Save & Reconnect
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleTestConnection}>
                    Test Connection
                  </Button>
                  {saveMessage && (
                    <span className="text-sm text-accent-green">{saveMessage}</span>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Dex Settings link */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BrainCircuit className="w-4 h-4" />
                  Dex Autonomy
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-text-secondary mb-3">
                  Configure how Dex operates — autonomy modes, sub-agent tiers, budget gates, notifications, and more.
                </p>
                <Button variant="secondary" size="sm" onClick={() => navigate('/dex/settings')}>
                  Open Dex Settings
                </Button>
              </CardContent>
            </Card>

            {/* About */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings className="w-4 h-4" />
                  About
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Version</span>
                    <span className="text-text-primary">1.0.0</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Framework</span>
                    <span className="text-text-primary">React + Vite</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Theme</span>
                    <span className="text-text-primary">Linear-style Dark</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-tertiary">Data Storage</span>
                    <span className="text-text-primary">App folder (server)</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="lm-studio">
          <LMStudioSettingsTab />
        </TabsContent>

        <TabsContent value="ollama">
          <OllamaSettingsTab />
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
