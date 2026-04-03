/**
 * DevOps — project service management page with cards for each project.
 * @module pages/DevOps
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Button } from '@/components/ui'
import { RefreshCw, WifiOff } from 'lucide-react'
import { fetchProjects } from '@/features/devops/DevOpsService'
import { ProjectCard } from '@/features/devops/ProjectCard'

export default function DevOps() {
  const queryClient = useQueryClient()

  const { data, isLoading, error } = useQuery({
    queryKey: ['devops-projects'],
    queryFn: fetchProjects,
    refetchInterval: 30000,
  })

  const allProjects = data?.projects ?? []
  const running = allProjects.filter(p => p.state === 'running').length
  const totalWithService = allProjects.filter(p => !!p.service_name).length

  return (
    <PageContainer>
      <PageHeader
        title="DevOps"
        description={
          isLoading
            ? 'Loading projects...'
            : `${allProjects.length} project${allProjects.length !== 1 ? 's' : ''} · ${running}/${totalWithService} services running`
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['devops-projects'] })}
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
        }
      />

      {error ? (
        <Card>
          <CardContent className="py-10 text-center">
            <div className="flex justify-center mb-3">
              <WifiOff className="w-8 h-8 text-accent-red" />
            </div>
            <p className="text-sm text-accent-red">Failed to load projects</p>
            <p className="text-xs text-text-tertiary mt-1">{(error as Error).message}</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <div className="flex flex-col gap-4">
          {[0, 1].map(i => (
            <Card key={i} className="animate-pulse">
              <CardContent className="py-20" />
            </Card>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {allProjects.map(project => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </PageContainer>
  )
}
