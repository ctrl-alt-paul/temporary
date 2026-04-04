/**
 * ModelSelector — reusable dropdown for selecting LLM models from the gateway.
 * Fetches models from /api/engines/models and groups by `group` field.
 */
import { useQuery } from '@tanstack/react-query'
import { getEngineModels } from '@/services/ProjectService'
import type { EngineModel } from '@/types/project'
import { cn } from '@/lib/utils'

interface ModelSelectorProps {
  value: string | null
  onChange: (model: string | null) => void
  label?: string
  className?: string
}

export function ModelSelector({ value, onChange, label, className }: ModelSelectorProps) {
  const { data: modelsMap } = useQuery({
    queryKey: ['engine-models'],
    queryFn: getEngineModels,
    staleTime: 120_000,
  })

  const models: EngineModel[] = modelsMap?.cursor ?? []

  // Group models by their `group` field
  const groups = new Map<string, EngineModel[]>()
  for (const m of models) {
    const g = m.group || 'Other'
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(m)
  }

  return (
    <div className={className}>
      {label && (
        <label className="text-xs font-medium text-text-secondary mb-1.5 block">{label}</label>
      )}
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        className={cn(
          'w-full rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-sm text-text-primary',
          'focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-accent-cyan/50',
          'appearance-none cursor-pointer transition-colors',
          'pr-8 bg-[url(\'data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2212%22%20height%3D%2212%22%20fill%3D%22%238888aa%22%20viewBox%3D%220%200%2024%2024%22%3E%3Cpath%20d%3D%22M7%2010l5%205%205-5z%22%2F%3E%3C%2Fsvg%3E\')] bg-no-repeat bg-[right_8px_center]',
        )}
      >
        <option value="" className="bg-bg-secondary text-text-primary">(Gateway default)</option>
        {[...groups.entries()].map(([groupName, groupModels]) => (
          <optgroup key={groupName} label={groupName} className="bg-bg-secondary text-text-secondary">
            {groupModels.map((m) => (
              <option key={m.id} value={m.id} className="bg-bg-secondary text-text-primary">
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  )
}
