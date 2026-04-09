/**
 * Playbooks library page — read-only browse surface for managed OS
 * definitions. Filterable by type, domain, status; searchable by title/key.
 *
 * Phase 4.1. Spec: docs/validation_playbooks_prompts_os/tasks/phase-4-management-ui/01-build-readonly-playbooks-library-and-detail-ui.md
 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Input, Select, EmptyState, ErrorCard, ListSkeleton } from '@/components/ui'
import { listDefinitions, getInventorySummary } from '@/services/OsDefinitionService'
import type { OsDefinitionType, OsDefinitionStatus, OsListFilters } from '@/services/OsDefinitionService'
import { DefinitionCard } from './components/DefinitionCard'

const TYPE_OPTIONS: Array<{ value: OsDefinitionType | ''; label: string }> = [
  { value: '',                label: 'All types' },
  { value: 'playbook',        label: 'Playbooks' },
  { value: 'prompt',          label: 'Prompts' },
  { value: 'validation',      label: 'Validations' },
  { value: 'parser_contract', label: 'Parser contracts' },
  { value: 'governance',      label: 'Governance' },
]

const DOMAIN_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '',             label: 'All domains' },
  { value: 'engineering',  label: 'Engineering' },
  { value: 'product',      label: 'Product' },
  { value: 'design',       label: 'Design' },
  { value: 'qa',           label: 'QA' },
  { value: 'ops',          label: 'Ops' },
  { value: 'marketing',    label: 'Marketing' },
  { value: 'discovery',    label: 'Discovery' },
  { value: 'project_chat', label: 'Project Chat' },
  { value: 'system',       label: 'System' },
]

const STATUS_OPTIONS: Array<{ value: OsDefinitionStatus | ''; label: string }> = [
  { value: '',          label: 'All statuses' },
  { value: 'draft',     label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived',  label: 'Archived' },
]

export default function PlaybooksLibraryPage() {
  const [type, setType] = useState<OsDefinitionType | ''>('')
  const [domain, setDomain] = useState('')
  const [status, setStatus] = useState<OsDefinitionStatus | ''>('')
  const [search, setSearch] = useState('')

  const filters: OsListFilters = useMemo(() => {
    const out: OsListFilters = {}
    if (type)   out.type = type
    if (domain) out.domain = domain
    if (status) out.status = status
    if (search.trim()) out.search = search.trim()
    return out
  }, [type, domain, status, search])

  const summaryQuery = useQuery({
    queryKey: ['os-inventory-summary'],
    queryFn: getInventorySummary,
  })

  const definitionsQuery = useQuery({
    queryKey: ['os-definitions', filters],
    queryFn: () => listDefinitions(filters),
  })

  return (
    <PageContainer>
      <PageHeader
        title="Playbooks"
        description="Inspect playbooks, prompts, validations, parser contracts, and execution governance from a single managed surface."
      />

      <SummaryStrip summary={summaryQuery.data} />

      {/* Filter bar */}
      <Card className="mb-4">
        <CardContent className="p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title or key…"
            data-testid="playbooks-search"
          />
          <Select
            value={type}
            options={TYPE_OPTIONS}
            onChange={(v) => setType(v as OsDefinitionType | '')}
            placeholder="All types"
          />
          <Select
            value={domain}
            options={DOMAIN_OPTIONS}
            onChange={(v) => setDomain(v)}
            placeholder="All domains"
          />
          <Select
            value={status}
            options={STATUS_OPTIONS}
            onChange={(v) => setStatus(v as OsDefinitionStatus | '')}
            placeholder="All statuses"
          />
        </CardContent>
      </Card>

      {/* Results */}
      {definitionsQuery.isLoading ? (
        <ListSkeleton rows={6} />
      ) : definitionsQuery.error ? (
        <ErrorCard error={definitionsQuery.error as Error} />
      ) : !definitionsQuery.data || definitionsQuery.data.definitions.length === 0 ? (
        <EmptyState
          message="No definitions match your filters"
          description="Try clearing the type, domain, status, or search filters."
        />
      ) : (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3"
          data-testid="playbooks-grid"
        >
          {definitionsQuery.data.definitions.map((d) => (
            <DefinitionCard key={d.id} definition={d} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}

interface SummaryStripProps {
  summary: { counts: Record<string, number> } | undefined
}

function SummaryStrip({ summary }: SummaryStripProps) {
  if (!summary) return null
  const { counts } = summary
  const items: Array<[string, number]> = [
    ['Playbooks', counts.playbooks ?? 0],
    ['Prompts', counts.prompts ?? 0],
    ['Validations', counts.validations ?? 0],
    ['Parser contracts', counts.parser_contracts ?? 0],
    ['Governance', counts.governance ?? 0],
  ]
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
      {items.map(([label, value]) => (
        <Card key={label}>
          <CardContent className="p-3">
            <p className="text-xs text-text-tertiary uppercase tracking-wide">{label}</p>
            <p className="text-xl font-semibold text-text-primary mt-1">{value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
