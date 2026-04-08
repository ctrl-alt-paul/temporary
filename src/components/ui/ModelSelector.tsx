/**
 * ModelSelector — reusable dropdown for selecting LLM models from the gateway.
 * Fetches ONLY the models configured in OpenClaw via gateway models.list RPC.
 * Uses the custom Select component for dark-themed rendering.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listModels } from '@/services/ModelService'
import { Select, type SelectOption } from './Select'
import { getModelProviderTextClass } from '@/lib/modelProviderColors'

interface ModelSelectorProps {
  value: string | null
  onChange: (model: string | null) => void
  label?: string
  className?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  includeGatewayDefault?: boolean
  placeholder?: string
  emptyLabel?: string
}

export function ModelSelector({
  value,
  onChange,
  label,
  className,
  disabled = false,
  size = 'md',
  includeGatewayDefault = true,
  placeholder = '(Gateway default)',
  emptyLabel,
}: ModelSelectorProps) {
  const { data } = useQuery({
    queryKey: ['models'],
    queryFn: listModels,
    staleTime: 60_000,
  })

  const options: SelectOption[] = useMemo(() => {
    const models = data?.models ?? []
    const resolvedOptions: SelectOption[] = models.map(m => ({
        value: m.id,
        label: m.name ?? m.id,
        group: typeof m.provider === 'string' ? m.provider : undefined,
        textClassName: getModelProviderTextClass(m.id, m.provider, m.name),
      }))
    const normalizedValue = value ?? ''

    if (normalizedValue && !resolvedOptions.some(option => option.value === normalizedValue)) {
      resolvedOptions.unshift({
        value: normalizedValue,
        label: normalizedValue,
        textClassName: getModelProviderTextClass(normalizedValue),
      })
    }

    if (includeGatewayDefault) {
      resolvedOptions.unshift({
        value: '',
        label: placeholder,
        textClassName: getModelProviderTextClass(''),
      })
    }

    if (resolvedOptions.length === 0 && emptyLabel) {
      resolvedOptions.push({
        value: '',
        label: emptyLabel,
        textClassName: getModelProviderTextClass(''),
      })
    }

    return resolvedOptions
  }, [data, emptyLabel, includeGatewayDefault, placeholder, value])

  return (
    <Select
      value={value ?? ''}
      onChange={(v) => onChange(v || null)}
      options={options}
      placeholder={placeholder}
      label={label}
      className={className}
      disabled={disabled}
      size={size}
    />
  )
}
