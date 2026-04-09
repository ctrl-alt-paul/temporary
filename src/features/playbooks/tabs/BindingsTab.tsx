/**
 * Bindings tab — list + create + edit + delete os_bindings rows for a definition.
 * Phase 4.1 shipped read-only; Phase 4.3 adds full mutation surface.
 */
import { useState, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import {
  Card,
  CardContent,
  EmptyState,
  ErrorCard,
  ListSkeleton,
  Button,
  FormDialog,
  ConfirmDialog,
} from '@/components/ui'
import { BindingRow } from '../components/BindingRow'
import { BindingForm } from '../components/BindingForm'
import {
  getDefinitionBindings,
  createBinding,
  updateBinding,
  deleteBinding,
} from '@/services/OsDefinitionService'
import type {
  OsBinding,
  CreateBindingInput,
  UpdateBindingInput,
} from '@/services/OsDefinitionService'

interface BindingsTabProps {
  definitionId: string
}

export function BindingsTab({ definitionId }: BindingsTabProps) {
  const queryClient = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-bindings', definitionId],
    queryFn: () => getDefinitionBindings(definitionId),
  })

  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<OsBinding | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OsBinding | null>(null)
  const [formValue, setFormValue] = useState<CreateBindingInput | UpdateBindingInput>({
    binding_type: 'task_execution',
  } as CreateBindingInput)

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['os-definition-bindings', definitionId] })
    queryClient.invalidateQueries({ queryKey: ['os-definition-detail', definitionId] })
  }, [queryClient, definitionId])

  const createMutation = useMutation({
    mutationFn: () => createBinding(definitionId, formValue as CreateBindingInput),
    onSuccess: () => { setCreateOpen(false); invalidate() },
  })

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('no edit target')
      return updateBinding(editTarget.id, formValue as UpdateBindingInput)
    },
    onSuccess: () => { setEditTarget(null); invalidate() },
  })

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!deleteTarget) throw new Error('no delete target')
      return deleteBinding(deleteTarget.id)
    },
    onSuccess: () => { setDeleteTarget(null); invalidate() },
  })

  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border/60">
          <h3 className="text-sm font-semibold text-text-primary">Bindings</h3>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setFormValue({ binding_type: 'task_execution' }); setCreateOpen(true) }}
            data-testid="bindings-add-button"
          >
            <Plus size={14} /> Add binding
          </Button>
        </div>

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
              <div key={binding.id} className="flex items-stretch border-b border-border/60 last:border-b-0">
                <div className="flex-1 min-w-0">
                  <BindingRow binding={binding} />
                </div>
                <div className="flex items-center gap-1 px-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => { setFormValue({ binding_type: binding.binding_type }); setEditTarget(binding) }}
                    title="Edit binding"
                    data-testid={`binding-edit-${binding.id}`}
                  >
                    <Pencil size={12} />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setDeleteTarget(binding)}
                    title="Delete binding"
                    data-testid={`binding-delete-${binding.id}`}
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <FormDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onSubmit={() => createMutation.mutate()}
          title="Add binding"
          submitLabel={createMutation.isPending ? 'Adding…' : 'Add'}
          loading={createMutation.isPending}
        >
          <BindingForm onChange={setFormValue} />
          {createMutation.error && (
            <p className="text-xs text-accent-red" data-testid="binding-create-error">
              {(createMutation.error as Error).message}
            </p>
          )}
        </FormDialog>

        <FormDialog
          open={!!editTarget}
          onClose={() => setEditTarget(null)}
          onSubmit={() => updateMutation.mutate()}
          title="Edit binding"
          submitLabel={updateMutation.isPending ? 'Saving…' : 'Save'}
          loading={updateMutation.isPending}
        >
          <BindingForm initial={editTarget} onChange={setFormValue} />
          {updateMutation.error && (
            <p className="text-xs text-accent-red" data-testid="binding-update-error">
              {(updateMutation.error as Error).message}
            </p>
          )}
        </FormDialog>

        <ConfirmDialog
          open={!!deleteTarget}
          title="Delete binding?"
          message={
            deleteTarget
              ? `Remove the ${deleteTarget.binding_type} binding for this definition? Existing attempts and validation results are unaffected.`
              : ''
          }
          confirmLabel={deleteMutation.isPending ? 'Deleting…' : 'Delete'}
          confirmVariant="danger"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => deleteMutation.mutate()}
        />
      </CardContent>
    </Card>
  )
}
