// Expandable row for a single workflow member. Collapsed shows the title, role badge,
// source file path, and version. Expanded fetches the definition's published content.
import { useState, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, AlertTriangle, FileText, Copy, Check } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { getDefinitionDetail } from '@/services/OsDefinitionService'
import type { OsWorkflowMember, OsWorkflowMemberRole } from '@/services/OsWorkflowService'
import { cn } from '@/lib/utils'

const ROLE_LABELS: Record<OsWorkflowMemberRole, string> = {
  primary: 'Primary',
  shared_common: 'Shared common',
  task_prompt: 'Task prompt',
  cli_prompt: 'CLI prompt',
  runtime_module: 'Runtime module',
  cross_cutting_validation: 'Validation',
  parser_contract: 'Parser contract',
  governance: 'Governance',
  member: 'Member',
}

const ROLE_VARIANTS: Record<OsWorkflowMemberRole, 'success' | 'info' | 'warning' | 'cyan' | 'purple' | 'default'> = {
  primary: 'success',
  shared_common: 'cyan',
  task_prompt: 'info',
  cli_prompt: 'info',
  runtime_module: 'purple',
  cross_cutting_validation: 'warning',
  parser_contract: 'default',
  governance: 'default',
  member: 'default',
}

/** Expandable row showing a single workflow member with file path and version. */
export function WorkflowMemberRow({ member }: { member: OsWorkflowMember }) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const canExpand = !member.missing && !!member.definition_id
  const displayPath = member.source_path ?? member.key

  const detailQuery = useQuery({
    queryKey: ['os-definition-detail', member.definition_id],
    queryFn: () => getDefinitionDetail(member.definition_id!),
    enabled: expanded && canExpand,
  })

  const versionNumber = member.current_version_number ?? detailQuery.data?.current_version?.version_number

  const handleCopyPath = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    navigator.clipboard?.writeText(displayPath)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, [displayPath])

  return (
    <div
      data-testid={`workflow-member-${member.key}`}
      className="rounded-lg border border-border bg-bg-secondary overflow-hidden"
    >
      <div
        role="button"
        tabIndex={canExpand ? 0 : undefined}
        onClick={() => canExpand && setExpanded((v) => !v)}
        onKeyDown={(e) => { if (canExpand && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setExpanded((v) => !v) } }}
        className={cn(
          'w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors',
          canExpand ? 'hover:bg-bg-tertiary cursor-pointer' : 'cursor-default',
        )}
      >
        <div className="w-4 shrink-0 text-text-tertiary">
          {canExpand
            ? expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />
            : null}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-text-primary truncate">
              {member.title ?? member.key}
            </span>
            <Badge variant={ROLE_VARIANTS[member.role]} className="text-[10px]">
              {ROLE_LABELS[member.role]}
            </Badge>
            {member.type && (
              <span className="text-[10px] uppercase tracking-wide text-text-tertiary">
                {member.type.replace('_', ' ')}
              </span>
            )}
            {member.runtime && (
              <span className="text-[10px] text-text-tertiary">runtime: {member.runtime}</span>
            )}
            {member.contract_key && (
              <span className="text-[10px] font-mono text-text-tertiary">{member.contract_key}</span>
            )}
            {member.condition && member.condition !== 'always' && member.condition !== 'always (post-completion)' && (
              <span className="text-[10px] text-accent-purple italic">{member.condition}</span>
            )}
            {member.missing && (
              <span className="inline-flex items-center gap-1 text-[10px] text-accent-orange">
                <AlertTriangle size={11} /> not seeded
              </span>
            )}
          </div>
          {/* File path — prominent display with copy button */}
          <div className="flex items-center gap-1.5 mt-0.5">
            <FileText size={11} className={member.source_path ? 'text-accent-cyan/60' : 'text-text-tertiary/40'} />
            <span className={cn(
              'text-[11px] font-mono truncate',
              member.source_path ? 'text-accent-cyan/80' : 'text-text-tertiary',
            )} title={displayPath}>
              {displayPath}
            </span>
            <button
              type="button"
              onClick={handleCopyPath}
              className="shrink-0 p-0.5 rounded text-text-tertiary/40 hover:text-text-secondary transition-colors"
              title="Copy path"
            >
              {copied ? <Check size={10} className="text-accent-green" /> : <Copy size={10} />}
            </button>
          </div>
        </div>
        {versionNumber != null && (
          <span className="text-[10px] text-text-tertiary font-mono tabular-nums shrink-0">v{versionNumber}</span>
        )}
      </div>

      {expanded && canExpand && (
        <div className="border-t border-border px-3 py-3 bg-bg-primary">
          {detailQuery.isLoading && (
            <p className="text-xs text-text-tertiary">Loading content…</p>
          )}
          {detailQuery.error && (
            <p className="text-xs text-accent-red">Failed to load: {(detailQuery.error as Error).message}</p>
          )}
          {detailQuery.data?.current_version ? (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="success" dot className="text-[10px]">
                  v{detailQuery.data.current_version.version_number}
                </Badge>
                <span className="text-[10px] text-text-tertiary">
                  {detailQuery.data.current_version.content_format}
                </span>
                {detailQuery.data.current_version.published_at && (
                  <span className="text-[10px] text-text-tertiary ml-auto">
                    published {formatDate(detailQuery.data.current_version.published_at)}
                  </span>
                )}
              </div>
              <pre className="text-[11px] font-mono text-text-secondary whitespace-pre-wrap max-h-96 overflow-auto">
                {detailQuery.data.current_version.content_body}
              </pre>
            </div>
          ) : detailQuery.data && !detailQuery.isLoading ? (
            <p className="text-xs text-text-tertiary">No published content available.</p>
          ) : null}
        </div>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  try { return new Date(iso).toLocaleDateString() } catch { return iso }
}
