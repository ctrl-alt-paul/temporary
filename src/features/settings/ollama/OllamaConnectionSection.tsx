/**
 * Ollama connection status and host/port configuration.
 * Shows connection indicator, model count, version, and input fields.
 */

import { Card, CardContent, CardHeader, CardTitle, Button, Input } from '@/components/ui'
import { Server, RefreshCw } from 'lucide-react'

type Props = {
  host: string
  port: string
  isConnected: boolean
  isLoading: boolean
  isFetching: boolean
  modelCount: number
  runningCount: number
  version: string | null
  onHostChange: (v: string) => void
  onPortChange: (v: string) => void
  onRefresh: () => void
}

export default function OllamaConnectionSection({
  host, port, isConnected, isLoading, isFetching,
  modelCount, runningCount, version,
  onHostChange, onPortChange, onRefresh,
}: Props) {
  return (
    <Card accent={isConnected ? 'green' : 'red'}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Server className="w-4 h-4" />
          Ollama Connection
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between p-3 bg-bg-tertiary rounded-lg">
          <div className="flex items-center gap-3">
            <div className={`w-2.5 h-2.5 rounded-full ${
              isConnected ? 'bg-accent-green animate-pulse'
                : isLoading ? 'bg-accent-amber animate-pulse'
                : 'bg-accent-red'
            }`} />
            <div>
              <p className="text-sm font-medium text-text-primary">
                {isConnected ? 'Connected' : isLoading ? 'Connecting...' : 'Disconnected'}
              </p>
              <p className="text-xs text-text-tertiary">
                {host}:{port}
                {isConnected && <> &middot; {modelCount} model{modelCount !== 1 ? 's' : ''}</>}
                {runningCount > 0 && <> &middot; {runningCount} running</>}
                {version && <> &middot; v{version}</>}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={onRefresh} disabled={isFetching}>
            <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Host"
            value={host}
            onChange={e => onHostChange(e.target.value)}
            placeholder="192.168.1.10"
          />
          <Input
            label="Port"
            type="number"
            value={port}
            onChange={e => onPortChange(e.target.value)}
            placeholder="11434"
          />
        </div>
      </CardContent>
    </Card>
  )
}
