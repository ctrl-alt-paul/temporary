/**
 * Definition detail page — tabbed inspection of a single OS definition.
 * Phase 4.1: Overview, Bindings, Versions tabs (read-only).
 * Phase 4.2: Evidence + Validation tabs (read-only) added.
 * Draft editing arrives in Phase 4 Task 03.
 *
 * Spec: docs/validation_playbooks_prompts_os/06-phase-4-management-ui.md
 */
import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import { Badge, ErrorCard, ListSkeleton } from '@/components/ui'
import { getDefinitionDetail } from '@/services/OsDefinitionService'
import { DefinitionTypeIcon } from './components/DefinitionTypeIcon'
import { OverviewTab } from './tabs/OverviewTab'
import { BindingsTab } from './tabs/BindingsTab'
import { VersionsTab } from './tabs/VersionsTab'
import { EvidenceTab } from './tabs/EvidenceTab'
import { ValidationTab } from './tabs/ValidationTab'

export default function DefinitionDetailPage() {
  const { id } = useParams<{ id: string }>()

  const { data, isLoading, error } = useQuery({
    queryKey: ['os-definition-detail', id],
    queryFn: () => getDefinitionDetail(id!),
    enabled: !!id,
  })

  if (isLoading) {
    return <PageContainer><ListSkeleton rows={5} /></PageContainer>
  }
  if (error) {
    return <PageContainer><ErrorCard error={error as Error} /></PageContainer>
  }
  if (!data) return null

  const { definition } = data

  return (
    <PageContainer>
      <Link
        to="/playbooks"
        className="inline-flex items-center gap-1 text-sm text-text-tertiary hover:text-text-primary mb-3"
      >
        <ArrowLeft size={14} /> Back to Playbooks
      </Link>

      <header className="flex items-start justify-between gap-4 mb-6">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-bg-tertiary flex items-center justify-center flex-shrink-0">
            <DefinitionTypeIcon type={definition.type} size={20} className="text-accent-cyan" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-text-primary truncate" title={definition.title}>
              {definition.title}
            </h1>
            <p className="text-sm font-mono text-text-tertiary truncate mt-1">{definition.key}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {definition.domain && <Badge variant="info">{definition.domain}</Badge>}
          <Badge
            variant={definition.status === 'published' ? 'success' : definition.status === 'draft' ? 'warning' : 'default'}
            dot
          >
            {definition.status}
          </Badge>
        </div>
      </header>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="bindings">Bindings ({data.usage.binding_count})</TabsTrigger>
          <TabsTrigger value="evidence">Evidence</TabsTrigger>
          <TabsTrigger value="validation">Validation</TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <OverviewTab detail={data} />
        </TabsContent>
        <TabsContent value="bindings">
          <BindingsTab definitionId={definition.id} />
        </TabsContent>
        <TabsContent value="evidence">
          <EvidenceTab definitionId={definition.id} />
        </TabsContent>
        <TabsContent value="validation">
          <ValidationTab definitionId={definition.id} />
        </TabsContent>
        <TabsContent value="versions">
          <VersionsTab definitionId={definition.id} currentVersionId={definition.current_version_id} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
