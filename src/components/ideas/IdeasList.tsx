/**
 * Ideas list — grid of idea cards with status, canvas fill, and actions.
 */
import { useState } from 'react'
import { Plus, Archive, Trash2, Pencil, Check, X, Copy, FlaskConical } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import type { Idea } from '@/services/IdeasService'
import { STATUS_LABELS } from '@/services/IdeasService'
import type { BadgeVariant } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { formatDate } from '@/services/dateTimeFormat'

/** Hardcoded template idea ID for quick test duplication */
const TEMPLATE_IDEA_ID = '16629f7e-324e-479b-9f16-698c8fc56b15'

const statusToVariant: Record<string, BadgeVariant> = {
  exploring: 'cyan',
  draft: 'purple',
  briefed: 'amber',
  approved: 'green',
  shelved: 'default',
  killed: 'red',
}

const statusToAccent: Record<string, 'cyan' | 'purple' | 'amber' | 'green' | 'red' | 'none'> = {
  exploring: 'cyan',
  draft: 'purple',
  briefed: 'amber',
  approved: 'green',
  shelved: 'none',
  killed: 'red',
}

interface IdeasListProps {
  ideas: Idea[]
  onSelect: (idea: Idea) => void
  onCreate: (name: string) => void
  onDelete: (id: string) => void
  onUpdateStatus: (id: string, status: string) => void
  onRename?: (id: string, name: string) => void
  onDuplicate?: (id: string) => void
}

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60000)
  if (diffMins < 1) return 'just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return `${diffDays}d ago`
  return formatDate(date)
}

/** Fill bar: visual indicator of canvas sections filled (out of 9) */
function FillBar({ filled, total }: { filled: number; total: number }) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={cn(
            'h-1.5 flex-1 rounded-full',
            i < filled ? 'bg-accent-cyan' : 'bg-bg-active'
          )}
        />
      ))}
    </div>
  )
}

export function IdeasList({ ideas, onSelect, onCreate, onDelete, onUpdateStatus, onRename, onDuplicate }: IdeasListProps) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [showCreate, setShowCreate] = useState(false)

  const handleCreate = () => {
    if (newName.trim()) {
      onCreate(newName.trim())
      setNewName('')
      setShowCreate(false)
    }
  }

  // Check if template idea exists in the list
  const hasTemplate = ideas.some(i => i.id === TEMPLATE_IDEA_ID)

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Your Ideas</h2>
          <p className="text-xs text-text-tertiary mt-1">{ideas.length} idea{ideas.length !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          {hasTemplate && onDuplicate && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onDuplicate(TEMPLATE_IDEA_ID)}
              title="Create a new test idea from the Gloworm template"
            >
              <FlaskConical className="w-4 h-4 mr-1" />
              New from Template
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-1" />
            New Idea
          </Button>
        </div>
      </div>

      {/* Create dialog */}
      {showCreate && (
        <Card accent="cyan" className="mb-4">
          <CardContent>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="What's the idea?"
                className="flex-1 bg-bg-tertiary border border-border rounded-md px-3 py-2 text-sm text-text-primary placeholder-text-tertiary focus:border-accent-cyan focus:outline-none"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate()
                  if (e.key === 'Escape') setShowCreate(false)
                }}
                autoFocus
              />
              <Button variant="primary" size="sm" onClick={handleCreate} disabled={!newName.trim()}>
                Create
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Ideas grid */}
      {ideas.length === 0 && !showCreate ? (
        <Card className="text-center py-12">
          <CardContent>
            <p className="text-text-tertiary text-sm mb-4">No ideas yet. Start exploring!</p>
            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
              <Plus className="w-4 h-4 mr-1" />
              New Idea
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {ideas.map((idea) => {
            const statusInfo = STATUS_LABELS[idea.status] || STATUS_LABELS.exploring
            return (
              <Card
                key={idea.id}
                accent={statusToAccent[idea.status] || 'none'}
                hoverable
                className="group"
                onClick={() => onSelect(idea)}
              >
                <CardContent>
                  <div className="flex items-start justify-between mb-2">
                    {editingId === idea.id ? (
                      <div className="flex items-center gap-1 flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          className="flex-1 min-w-0 bg-bg-tertiary border border-accent-cyan/50 rounded px-2 py-0.5 text-sm text-text-primary focus:border-accent-cyan focus:outline-none"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editName.trim()) { onRename?.(idea.id, editName.trim()); setEditingId(null) }
                            if (e.key === 'Escape') setEditingId(null)
                          }}
                          autoFocus
                        />
                        <button onClick={(e) => { e.stopPropagation(); if (editName.trim()) { onRename?.(idea.id, editName.trim()); setEditingId(null) } }} className="text-accent-green hover:text-accent-green/80 p-0.5">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setEditingId(null) }} className="text-text-tertiary hover:text-text-secondary p-0.5">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <h3 className="text-sm font-medium text-text-primary truncate flex-1">{idea.name}</h3>
                    )}
                    <Badge variant={statusToVariant[idea.status] || 'default'} dot>
                      {statusInfo.emoji} {statusInfo.label}
                    </Badge>
                  </div>

                  {idea.summary && (
                    <p className="text-xs text-text-tertiary mb-3 line-clamp-2">{idea.summary}</p>
                  )}

                  <FillBar filled={idea.sections_filled || 0} total={9} />

                  <div className="flex items-center justify-between mt-3">
                    <span className="text-[10px] text-text-tertiary">
                      {formatRelativeTime(idea.updated_at)}
                    </span>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      {onDuplicate && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onDuplicate(idea.id) }}
                          className="text-text-tertiary hover:text-accent-cyan p-1"
                          title="Duplicate"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onRename && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setEditingId(idea.id); setEditName(idea.name) }}
                          className="text-text-tertiary hover:text-accent-cyan p-1"
                          title="Rename"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {idea.status === 'exploring' && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onUpdateStatus(idea.id, 'shelved') }}
                          className="text-text-tertiary hover:text-accent-purple p-1"
                          title="Shelve"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); onDelete(idea.id) }}
                        className="text-text-tertiary hover:text-accent-red p-1"
                        title="Archive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
