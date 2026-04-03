/**
 * AttemptRows — Expandable table rows showing individual task attempt details
 * (cost, tokens, engine, duration) within the project report task table.
 * @module
 */
import { useQuery } from '@tanstack/react-query'
import { getTaskAttempts } from '@/services/TaskService'
import { formatDurationFromSecs as formatDuration } from '@/infra/format-time/format-duration'

function formatCost(cost: number): string {
  return cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`
}

export interface AttemptRowsProps {
  taskId: string
}

export function AttemptRows({ taskId }: AttemptRowsProps) {
  const attemptsQuery = useQuery({
    queryKey: ['task-attempts-report', taskId],
    queryFn: async () => { try { return await getTaskAttempts(taskId) } catch { return { attempts: [] } } },
    staleTime: 30_000,
  })
  const attempts = attemptsQuery.data?.attempts ?? []
  if (attemptsQuery.isLoading) return <tr><td colSpan={6} className="px-6 py-1 text-[10px] text-text-quaternary">Loading...</td></tr>
  if (attempts.length === 0) return null
  return (
    <>
      {attempts.map((a: Record<string, any>) => {
        const dur = a.started_at && a.completed_at ? Math.round((new Date(a.completed_at).getTime() - new Date(a.started_at).getTime()) / 1000) : 0
        const eng = a.session_key?.startsWith('cli:') ? (a.session_key.includes('claude-code') ? 'CC' : 'Cursor') : 'OC'
        return (
          <tr key={a.id} className="bg-bg-primary/30">
            <td className="px-6 py-1 text-[10px] text-text-tertiary">
              Attempt {a.attempt}
              {a.status === 'completed' && <span className="text-accent-green ml-1">✓</span>}
              {a.status === 'failed' && <span className="text-accent-red ml-1">✗</span>}
            </td>
            <td className="text-center px-2 py-1 text-[10px] text-text-quaternary">{a.status}</td>
            <td className="text-center px-2 py-1 text-[10px] text-text-quaternary">{a.model_used || '—'}</td>
            <td className="text-right px-2 py-1 text-[10px] text-text-quaternary font-mono">{a.cost_usd ? formatCost(a.cost_usd) : '—'}</td>
            <td className="text-right px-2 py-1 text-[10px] text-text-quaternary font-mono">{a.tokens_output ? `${(a.tokens_output / 1000).toFixed(0)}K` : '—'}</td>
            <td className="text-right px-3 py-1 text-[10px] text-text-quaternary">{eng} {dur > 0 ? formatDuration(dur) : ''}</td>
          </tr>
        )
      })}
    </>
  )
}
