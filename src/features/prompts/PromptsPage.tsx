import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Button, Input, FormDialog, EmptyState, ErrorCard, ListSkeleton } from '@/components/ui'
import { getPrompts, updatePrompt, addPrompt, deletePrompt } from '@/services'
import type { Prompt } from '@/types'
import { Plus, Pencil, Trash2 } from 'lucide-react'

export default function PromptsPage() {
  const queryClient = useQueryClient()
  const [editPrompt, setEditPrompt] = useState<Prompt | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [formBody, setFormBody] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['prompts'],
    queryFn: getPrompts,
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<Prompt> }) => updatePrompt(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prompts'] })
      setEditPrompt(null)
    },
  })

  const addMutation = useMutation({
    mutationFn: (payload: Pick<Prompt, 'title' | 'description' | 'body'>) => addPrompt(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prompts'] })
      setAddOpen(false)
      setFormTitle('')
      setFormDescription('')
      setFormBody('')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deletePrompt,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['prompts'] }),
  })

  const prompts = data?.prompts ?? []

  const openEdit = (p: Prompt) => {
    setEditPrompt(p)
    setFormTitle(p.title)
    setFormDescription(p.description)
    setFormBody(p.body)
  }

  const handleEditSave = () => {
    if (!editPrompt) return
    updateMutation.mutate({
      id: editPrompt.id,
      payload: { title: formTitle, description: formDescription, body: formBody },
    })
  }

  const handleAdd = () => {
    addMutation.mutate({ title: formTitle, description: formDescription, body: formBody })
  }

  return (
    <PageContainer>
      <PageHeader
        title="Prompts"
        description="Manage prompts for Chat (button prompts are editable but cannot be deleted)."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setFormTitle('')
              setFormDescription('')
              setFormBody('')
              setAddOpen(true)
            }}
          >
            <Plus className="w-4 h-4" />
            Add
          </Button>
        }
      />

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8"><ListSkeleton rows={4} /></div>
          ) : error ? (
            <div className="p-4"><ErrorCard error={error as Error} /></div>
          ) : prompts.length === 0 ? (
            <EmptyState message="No prompts yet" description="Add one or they will be seeded when the server starts." />
          ) : (
            <>
              <div className="space-y-3 md:hidden p-4">
                {prompts.map((p) => (
                  <div key={p.id} className="rounded-lg border border-border/60 bg-bg-tertiary/20 p-3 space-y-3">
                    <div>
                      <p className="text-sm font-medium text-text-primary">{p.title}</p>
                      <p className="text-xs text-text-secondary mt-1">{p.description || '—'}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => openEdit(p)} disabled={updateMutation.isPending} className="flex-1">
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => deleteMutation.mutate(p.id)} disabled={p.fixed || deleteMutation.isPending} title={p.fixed ? 'Cannot delete fixed prompt' : 'Delete'} className="flex-1">
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left px-4 py-3 text-text-tertiary font-medium">Title</th>
                      <th className="text-left px-4 py-3 text-text-tertiary font-medium">Description</th>
                      <th className="text-right px-4 py-3 text-text-tertiary font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prompts.map((p) => (
                      <tr key={p.id} className="border-b border-border hover:bg-bg-tertiary/30">
                        <td className="px-4 py-3 text-text-primary">{p.title}</td>
                        <td className="px-4 py-3 text-text-secondary max-w-md truncate">{p.description || '—'}</td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openEdit(p)}
                            disabled={updateMutation.isPending}
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => deleteMutation.mutate(p.id)}
                            disabled={p.fixed || deleteMutation.isPending}
                            title={p.fixed ? 'Cannot delete fixed prompt' : 'Delete'}
                            className="ml-2"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <FormDialog open={!!editPrompt} onClose={() => setEditPrompt(null)} onSubmit={handleEditSave} title="Edit prompt" loading={updateMutation.isPending}>
        <Input label="Title" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="e.g. Save to Memory" />
        <Input label="Brief description" value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder="Short description for dropdown" />
        <div className="space-y-1.5">
          <label className="block text-sm text-text-secondary">Body (text sent to agent)</label>
          <textarea
            value={formBody}
            onChange={(e) => setFormBody(e.target.value)}
            placeholder="Prompt text..."
            rows={6}
            className="w-full px-3 py-2 rounded-md bg-bg-tertiary border border-border text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y min-h-[120px]"
          />
        </div>
      </FormDialog>

      <FormDialog open={addOpen} onClose={() => setAddOpen(false)} onSubmit={handleAdd} title="Add prompt" submitLabel="Add" loading={addMutation.isPending} disabled={!formTitle.trim() || !formBody.trim()}>
        <Input label="Title" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="e.g. My prompt" />
        <Input label="Brief description" value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder="Short description for dropdown" />
        <div className="space-y-1.5">
          <label className="block text-sm text-text-secondary">Body (text sent to agent)</label>
          <textarea
            value={formBody}
            onChange={(e) => setFormBody(e.target.value)}
            placeholder="Prompt text..."
            rows={6}
            className="w-full px-3 py-2 rounded-md bg-bg-tertiary border border-border text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-accent-cyan/50 focus:border-accent-cyan resize-y min-h-[120px]"
          />
        </div>
      </FormDialog>
    </PageContainer>
  )
}
