/**
 * ImpactBanner — impact assessment banner with approve/reject/dismiss actions.
 * @module components/project/ImpactBanner
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, MessageSquare } from 'lucide-react'
import { Card, CardContent } from '@/components/ui'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { decideOnItem, updateAssessmentStatus } from '@/services/ImpactService'
import type { ImpactAssessment } from '@/services/ImpactService'

/**
 * Renders an impact assessment banner showing affected items with
 * per-item approve/dismiss actions and a dismiss-all button.
 */
export function ImpactBanner({ assessment, projectId, ideaId }: { assessment: ImpactAssessment; projectId: string; ideaId?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const decideMut = useMutation({
    mutationFn: ({ itemId, decision, notes }: { itemId: string; decision: string; notes?: string }) =>
      decideOnItem(itemId, decision, notes),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] }) },
  })

  const dismissMut = useMutation({
    mutationFn: () => updateAssessmentStatus(assessment.id, 'dismissed'),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['active-assessment', projectId] }) },
  })

  const affectedItems = assessment.items.filter(i => i.impact_level !== 'none')
  const undecidedItems = affectedItems.filter(i => !i.ceo_decision)
  const isActionable = assessment.status === 'ready' && undecidedItems.length > 0

  return (
    <Card className="mb-4 border-accent-yellow/30">
      <CardContent className="py-3">
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-accent-yellow" />
            <p className="text-xs font-semibold text-text-primary">Impact Assessment</p>
          </div>
          {(assessment.status === 'pending' || assessment.status === 'ready') && (
            <Button variant="secondary" size="sm" onClick={() => dismissMut.mutate()} disabled={dismissMut.isPending}>Dismiss</Button>
          )}
        </div>
        {assessment.summary && <p className="text-xs text-text-secondary mb-2">{assessment.summary}</p>}
        {assessment.pendingQuestions > 0 && (
          <Button variant="primary" size="sm" onClick={() => navigate(`/ideas?open=${ideaId || assessment.project_id}`)} className="mb-2">
            <MessageSquare className="w-3.5 h-3.5 mr-1.5" /> Answer {assessment.pendingQuestions} Question{assessment.pendingQuestions !== 1 ? 's' : ''}
          </Button>
        )}
        {affectedItems.map(item => (
          <div key={item.id} className="rounded-lg border border-border bg-bg-secondary p-2 mb-1 flex items-start gap-2">
            <div className={cn('w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
              item.impact_level === 'major' || item.impact_level === 'invalidated' ? 'bg-accent-red' : 'bg-accent-yellow'
            )} />
            <div className="flex-1 min-w-0">
              <span className="text-xs text-text-primary">{item.task_title}</span>
              <span className="text-[10px] text-text-tertiary ml-2">{item.impact_level} → {item.recommendation}</span>
              {isActionable && !item.ceo_decision && (
                <div className="flex gap-1 mt-1">
                  <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'approved' })}
                    className="px-2 py-0.5 rounded text-[10px] font-medium bg-accent-green/10 text-accent-green hover:bg-accent-green/20">Accept</button>
                  <button onClick={() => decideMut.mutate({ itemId: item.id, decision: 'dismissed' })}
                    className="px-2 py-0.5 rounded text-[10px] font-medium bg-bg-tertiary text-text-tertiary hover:text-text-secondary">Dismiss</button>
                </div>
              )}
              {item.ceo_decision && <span className="text-[10px] text-accent-green ml-2">✓ {item.ceo_decision}</span>}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
