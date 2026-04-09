/**
 * Bindings tab — fetches and renders all os_bindings rows for a definition.
 * Read-only in Phase 4.1; edit affordances arrive in Phase 4 Task 03.
 */
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, EmptyState, ErrorCard, ListSkeleton } from '@/components/ui'
import { BindingRow } from '../components/BindingRow'
import { getDefinitionBindings } from '@/services/OsDefinitionService'

interface BindingsTabProps {
  definitionId: string
}

export function BindingsTab({ definitionId }: BindingsTabProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-bindings', definitionId],
    queryFn: () => getDefinitionBindings(definitionId),
  })

  return (
    <Card>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-4"><ListSkeleton rows={3} /></div>
        ) : error ? (
          <div className="p-4"><ErrorCard error={error as Error} /></div>
        ) : !data || data.bindings.length === 0 ? (
          <EmptyState
            message="No bindings"
            description="This definition isn't currently scoped to any context."
          />
        ) : (
          <div data-testid="bindings-list">
            {data.bindings.map((binding) => (
              <BindingRow key={binding.id} binding={binding} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
