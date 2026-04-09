/**
 * Evidence tab — recent attempts scored against this definition.
 * Filterable by engine, status, and date range; expandable rows show
 * artifacts and validation results.
 *
 * Phase 4.2 — read-only. Backed by GET /api/os/definitions/:id/attempts.
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton, Select, Input } from '@/components/ui'
import { getDefinitionAttempts } from '@/services/OsDefinitionService'
import type { OsAttemptStatus, OsEngineType } from '@/services/OsDefinitionService'
import { AttemptRow } from '../components/AttemptRow'

interface EvidenceTabProps {
  definitionId: string
}

const ENGINE_OPTIONS = [
  { value: '',           label: 'All engines' },
  { value: 'openclaw',   label: 'OpenClaw' },
  { value: 'claude-cli', label: 'Claude CLI' },
  { value: 'cursor',     label: 'Cursor' },
  { value: 'manual',     label: 'Manual' },
  { value: 'system',     label: 'System' },
]

const STATUS_OPTIONS = [
  { value: '',          label: 'All statuses' },
  { value: 'running',   label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed',    label: 'Failed' },
  { value: 'partial',   label: 'Partial' },
  { value: 'cancelled', label: 'Cancelled' },
]

export function EvidenceTab({ definitionId }: EvidenceTabProps) {
  const [engine, setEngine] = useState<OsEngineType | ''>('')
  const [status, setStatus] = useState<OsAttemptStatus | ''>('')
  const [since, setSince] = useState('')
  const [until, setUntil] = useState('')

  const filters = useMemo(() => {
    const out: Record<string, string> = {}
    if (engine) out.engine_type = engine
    if (status) out.status = status
    if (since)  out.since = since
    if (until)  out.until = until
    return out
  }, [engine, status, since, until])

  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-attempts', definitionId, filters],
    queryFn: () => getDefinitionAttempts(definitionId, filters as any),
  })

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <Select
            value={engine}
            options={ENGINE_OPTIONS}
            onChange={(v) => setEngine(v as OsEngineType | '')}
            placeholder="All engines"
          />
          <Select
            value={status}
            options={STATUS_OPTIONS}
            onChange={(v) => setStatus(v as OsAttemptStatus | '')}
            placeholder="All statuses"
          />
          <Input
            type="datetime-local"
            value={since}
            onChange={(e) => setSince(e.target.value)}
            placeholder="Since"
          />
          <Input
            type="datetime-local"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
            placeholder="Until"
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4"><ListSkeleton rows={4} /></div>
          ) : error ? (
            <div className="p-4"><ErrorCard error={error as Error} /></div>
          ) : !data || data.attempts.length === 0 ? (
            <EmptyState
              message="No attempts linked to this definition yet"
              description="Attempts appear here once the validation executor runs against canonical evidence."
            />
          ) : (
            <div data-testid="evidence-attempts-list">
              {data.attempts.map((a) => (
                <AttemptRow key={a.id} attempt={a} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
