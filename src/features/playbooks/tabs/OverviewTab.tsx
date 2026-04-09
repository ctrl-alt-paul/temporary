/**
 * Overview tab — shows definition metadata + the current published version's
 * content body. Markdown content (playbooks/prompts) is rendered as a
 * preformatted block; JSON content (validation/parser_contract/governance)
 * is pretty-printed.
 *
 * Phase 4.1 — read-only viewer.
 * Phase 4.3 — adds an Edit button that opens DraftEditorPanel for the
 * draft → save → diff → publish flow.
 * Phase 4.4 — adds an AI Review button that opens AiReviewPanel for the
 * model → recommendations → accept → draft flow.
 */
import { useState } from 'react'
import { Pencil, Sparkles } from 'lucide-react'
import { Card, CardContent, EmptyState, Button } from '@/components/ui'
import type { OsDefinitionDetail } from '@/services/OsDefinitionService'
import { DraftEditorPanel } from '../components/DraftEditorPanel'
import { AiReviewPanel } from '../components/AiReviewPanel'

interface OverviewTabProps {
  detail: OsDefinitionDetail
}

export function OverviewTab({ detail }: OverviewTabProps) {
  const { definition, current_version, usage } = detail
  const [editing, setEditing] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const archived = definition.status === 'archived'

  return (
    <div className="space-y-4">
      {/* Metadata grid */}
      <Card>
        <CardContent className="p-4">
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <MetaItem label="Type" value={definition.type} />
            <MetaItem label="Domain" value={definition.domain ?? '—'} />
            <MetaItem label="Status" value={definition.status} />
            <MetaItem label="Bindings" value={String(usage.binding_count)} />
            <MetaItem label="Key" value={definition.key} mono />
            <MetaItem label="Created" value={formatDate(definition.created_at)} />
            <MetaItem label="Updated" value={formatDate(definition.updated_at)} />
            <MetaItem
              label="Published"
              value={current_version?.published_at ? formatDate(current_version.published_at) : '—'}
            />
          </dl>
        </CardContent>
      </Card>

      {/* Editor OR AI review OR content viewer (mutually exclusive) */}
      {editing ? (
        <DraftEditorPanel detail={detail} onDiscard={() => setEditing(false)} />
      ) : reviewing ? (
        <AiReviewPanel
          detail={detail}
          onClose={() => setReviewing(false)}
          onDraftCreated={() => { setReviewing(false); setEditing(true) }}
        />
      ) : (
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">Current published content</h3>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReviewing(true)}
                  disabled={archived || !current_version}
                  title={
                    archived
                      ? 'Archived definitions cannot be reviewed'
                      : !current_version
                      ? 'Publish a version before requesting AI review'
                      : 'Run an AI review against this definition'
                  }
                  data-testid="overview-ai-review-button"
                >
                  <Sparkles size={14} />
                  AI Review
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditing(true)}
                  disabled={archived}
                  title={archived ? 'Archived definitions cannot be edited' : 'Edit this definition'}
                  data-testid="overview-edit-button"
                >
                  <Pencil size={14} />
                  Edit
                </Button>
              </div>
            </div>
            {current_version ? (
              <pre
                data-testid="definition-content"
                className="text-xs text-text-secondary bg-bg-tertiary/30 rounded p-4 overflow-auto whitespace-pre-wrap font-mono"
              >
                {formatBody(current_version.content_format, current_version.content_body)}
              </pre>
            ) : (
              <EmptyState message="No published version yet" />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

interface MetaItemProps {
  label: string
  value: string
  mono?: boolean
}

function MetaItem({ label, value, mono }: MetaItemProps) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-tertiary uppercase tracking-wide">{label}</dt>
      <dd className={`mt-1 text-text-primary truncate ${mono ? 'font-mono text-xs' : ''}`} title={value}>
        {value}
      </dd>
    </div>
  )
}

function formatBody(format: string, body: string): string {
  if (format !== 'json') return body
  try {
    return JSON.stringify(JSON.parse(body), null, 2)
  } catch {
    return body
  }
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString()
  } catch {
    return iso
  }
}
