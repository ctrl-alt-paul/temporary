import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent } from '@/components/ui'
import { Lightbulb } from 'lucide-react'

export default function IdeasLab() {
  return (
    <PageContainer>
      <PageHeader
        title="Ideas Lab"
        description="Explore, debate, and refine product ideas"
      />
      <Card accent="cyan" glow>
        <CardContent>
          <div className="flex items-center gap-3 text-text-secondary">
            <Lightbulb className="w-5 h-5 text-accent-cyan" />
            <p className="text-sm">
              Ideas Lab is coming in Phase 2. This is where you and Dex will flesh out product ideas using the canvas + chat model.
            </p>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  )
}
