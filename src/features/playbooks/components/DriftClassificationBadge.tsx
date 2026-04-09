/**
 * Coloured badge for the five drift classifications. Maps each
 * classification to a stable Badge variant so the UI uses one consistent
 * colour vocabulary across the Validation tab, the recent-failures list,
 * and the per-attempt result summary.
 */
import { Badge } from '@/components/ui'
import type { OsDriftClassification } from '@/services/OsDefinitionService'

interface DriftClassificationBadgeProps {
  classification: OsDriftClassification | null
  className?: string
}

const VARIANT: Record<OsDriftClassification, 'red' | 'amber' | 'purple' | 'magenta' | 'blue'> = {
  execution_issue: 'red',
  playbook_gap: 'amber',
  validation_gap: 'purple',
  prompt_gap: 'magenta',
  infra_issue: 'blue',
}

const LABEL: Record<OsDriftClassification, string> = {
  execution_issue: 'Execution issue',
  playbook_gap: 'Playbook gap',
  validation_gap: 'Validation gap',
  prompt_gap: 'Prompt gap',
  infra_issue: 'Infra issue',
}

export function DriftClassificationBadge({ classification, className }: DriftClassificationBadgeProps) {
  if (!classification) {
    return <Badge variant="default" className={className}>unclassified</Badge>
  }
  return (
    <Badge variant={VARIANT[classification]} dot className={className}>
      {LABEL[classification]}
    </Badge>
  )
}
