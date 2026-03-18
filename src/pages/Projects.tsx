import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, Button } from '@/components/ui'
import { FolderKanban, Plus } from 'lucide-react'

export default function Projects() {
  return (
    <PageContainer>
      <PageHeader
        title="Projects"
        description="Your projects and workspace data"
        actions={
          <Button variant="secondary" size="sm">
            <Plus className="w-4 h-4" />
            New Project
          </Button>
        }
      />

      <Card>
        <CardContent className="py-16 text-center">
          <div className="flex justify-center mb-4">
            <div className="p-4 bg-bg-tertiary rounded-xl">
              <FolderKanban className="w-12 h-12 text-text-tertiary" />
            </div>
          </div>
          <h3 className="text-lg font-medium text-text-primary mb-2">Coming Soon</h3>
          <p className="text-text-tertiary max-w-md mx-auto">
            Projects will allow you to organize your work, track progress, and manage
            agent configurations across different initiatives.
          </p>
          <div className="mt-8 p-4 bg-bg-tertiary rounded-lg max-w-md mx-auto">
            <p className="text-xs text-text-secondary">
              This feature is under development. Your workspace data is stored in{' '}
              <code className="text-accent-cyan">~/.openclaw/workspace/projects/</code>
            </p>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  )
}
