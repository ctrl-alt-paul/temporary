/**
 * ModelSelector — reusable dropdown for selecting LLM models from the gateway.
 * Fetches ONLY the models configured in OpenClaw via gateway models.list RPC.
 * Uses the custom Select component for dark-themed rendering.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listModels } from '@/services/ModelService'
import { Select, type SelectOption } from './Select'

interface ModelSelectorProps {
  value: string | null
  onChange: (model: string | null) => void
  label?: string
  className?: string
}

export function ModelSelector({ value, onChange, label, className }: ModelSelectorProps) {
  const { data } = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    staleTime: 60_000,
  })

  const options: SelectOption[] = useMemo(() => {
    const models = data?.models ?? []
    return [
      { value: '', label: '(Gateway default)' },
      ...models.map(m => ({
        value: m.id,
        label: m.name ?? m.id,
        group: typeof m.provider === 'string' ? m.provider : undefined,
      })),
    ]
  }, [data])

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
