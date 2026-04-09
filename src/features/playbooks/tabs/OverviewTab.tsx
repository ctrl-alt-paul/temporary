/**
 * Overview tab — shows definition metadata + the current published version's
 * content body. Markdown content (playbooks/prompts) is rendered as a
 * preformatted block; JSON content (validation/parser_contract/governance)
 * is pretty-printed.
 *
 * Phase 4.1 — read-only. No editor; that arrives in Phase 4 Task 03.
 */
import { Card, CardContent, EmptyState } from '@/components/ui'
import type { OsDefinitionDetail } from '@/services/OsDefinitionService'

interface OverviewTabProps {
  detail: OsDefinitionDetail
}

export function OverviewTab({ detail }: OverviewTabProps) {
  const { definition, current_version, usage } = detail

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

      {/* Content body */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <h3 className="text-sm font-semibold text-text-primary">Current published content</h3>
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
