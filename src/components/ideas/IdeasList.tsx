/**
 * Ideas list — grid of idea cards with status, canvas fill, and actions.
 */
import { useState } from 'react'
import { Plus, Archive, Trash2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import type { Idea } from '@/services/IdeasService'
import { STATUS_LABELS } from '@/services/IdeasService'
import type { BadgeVariant } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'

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
  return date.toLocaleDateString()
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

export function IdeasList({ ideas, onSelect, onCreate, onDelete, onUpdateStatus }: IdeasListProps) {
  const [newName, setNewName] = useState('')
  const [showCreate, setShowCreate] = useState(false)

  const handleCreate = () => {
    if (newName.trim()) {
      onCreate(newName.trim())
      setNewName('')
      setShowCreate(false)
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Your Ideas</h2>
          <p className="text-xs text-text-tertiary mt-1">{ideas.length} idea{ideas.length !== 1 ? 's' : ''}</p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4 mr-1" />
          New Idea
        </Button>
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
                    <h3 className="text-sm font-medium text-text-primary truncate flex-1">{idea.name}</h3>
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
