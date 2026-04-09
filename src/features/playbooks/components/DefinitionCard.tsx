/**
 * Reusable card for the Playbooks library page. Shows a definition's
 * type icon, title, key, domain badge, and status. Click navigates to
 * the detail page.
 *
 * Phase 4.1 — read-only. No mutation affordances.
 */
import { Link } from 'react-router-dom'
import { Card, CardContent, Badge } from '@/components/ui'
import { DefinitionTypeIcon } from './DefinitionTypeIcon'
import type { OsDefinitionSummary, OsDefinitionType, OsDefinitionStatus } from '@/services/OsDefinitionService'

interface DefinitionCardProps {
  definition: OsDefinitionSummary
}

const STATUS_VARIANT: Record<OsDefinitionStatus, 'success' | 'warning' | 'default'> = {
  published: 'success',
  draft:     'warning',
  archived:  'default',
}

const TYPE_LABEL: Record<OsDefinitionType, string> = {
  playbook:        'Playbook',
  prompt:          'Prompt',
  validation:      'Validation',
  parser_contract: 'Parser contract',
  governance:      'Governance',
}

export function DefinitionCard({ definition }: DefinitionCardProps) {
  return (
    <Link
      to={`/playbooks/${encodeURIComponent(definition.id)}`}
      className="block focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 rounded-lg"
    >
      <Card className="hover:border-accent-cyan/40 transition-colors h-full">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <DefinitionTypeIcon type={definition.type} className="text-text-secondary flex-shrink-0" />
              <span className="text-xs text-text-tertiary uppercase tracking-wide">
                {TYPE_LABEL[definition.type] ?? definition.type}
              </span>
            </div>
            <Badge variant={STATUS_VARIANT[definition.status] ?? 'default'} dot>
              {definition.status}
            </Badge>
          </div>

          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text-primary truncate" title={definition.title}>
              {definition.title}
            </h3>
            <p className="text-xs text-text-tertiary font-mono truncate mt-1" title={definition.key}>
              {definition.key}
            </p>
          </div>

          {definition.domain && (
            <div>
              <Badge variant="info">{definition.domain}</Badge>
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  )
}
