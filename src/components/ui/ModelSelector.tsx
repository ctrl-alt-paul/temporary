/**
 * ModelSelector — reusable dropdown for selecting LLM models from the gateway.
 * Fetches models from /api/engines/models and groups by `group` field.
 * Uses the custom Select component for dark-themed rendering.
 */
import { useQuery } from '@tanstack/react-query'
import { getEngineModels } from '@/services/ProjectService'
import type { EngineModel } from '@/types/project'
import { Select, type SelectOption } from './Select'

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

  const options: SelectOption[] = [
    { value: '', label: '(Gateway default)' },
    ...models.map(m => ({
      value: m.id,
      label: m.label,
      group: m.group || 'Other',
    })),
  ]

  return (
    <Select
      value={value ?? ''}
      onChange={(v) => onChange(v || null)}
      options={options}
      placeholder="(Gateway default)"
      label={label}
      className={className}
    />
  )
}
