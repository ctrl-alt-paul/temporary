/**
 * Reusable row that renders an os_binding's scope as a sequence of dimension
 * pills (department / stage / task_type / runtime_type / engine_type / project_id).
 * Each non-null dimension becomes a pill; nulls are omitted (they're wildcards
 * per the binding resolver).
 *
 * Phase 4.1 — read-only. Edit affordances arrive in Phase 4 Task 03.
 */
import { Badge } from '@/components/ui'
import type { OsBinding } from '@/services/OsDefinitionService'

interface BindingRowProps {
  binding: OsBinding
}

const DIMENSION_LABEL: Record<string, string> = {
  department_id: 'department',
  stage:         'stage',
  task_type:     'task type',
  runtime_type:  'runtime',
  engine_type:   'engine',
  project_id:    'project',
}

export function BindingRow({ binding }: BindingRowProps) {
  const dimensions: Array<[string, string]> = []
  for (const dim of ['department_id', 'stage', 'task_type', 'runtime_type', 'engine_type', 'project_id'] as const) {
    const value = binding[dim]
    if (value != null && value !== '') dimensions.push([DIMENSION_LABEL[dim], String(value)])
  }

  return (
    <div
      className="flex items-center justify-between gap-3 py-3 px-4 border-b border-border/60 last:border-b-0"
      data-testid="binding-row"
    >
      <div className="flex items-center gap-2 min-w-0 flex-wrap">
        <Badge variant="purple">{binding.binding_type}</Badge>
        {dimensions.length === 0 ? (
          <span className="text-xs text-text-tertiary italic">global (no scope)</span>
        ) : (
          dimensions.map(([label, value]) => (
            <span
              key={`${label}-${value}`}
              className="text-xs text-text-secondary bg-bg-tertiary/50 px-2 py-0.5 rounded"
            >
              <span className="text-text-tertiary">{label}:</span> {value}
            </span>
          ))
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className="text-xs text-text-tertiary">priority {binding.priority}</span>
        {!binding.active && <Badge variant="default">inactive</Badge>}
      </div>
    </div>
  )
}
