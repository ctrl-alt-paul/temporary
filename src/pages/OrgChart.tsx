import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent } from '@/components/ui'
import { Badge } from '@/components/ui/Badge'


const departments = [
  { id: 'ceo', name: 'CEO', role: 'Paul', active: true, accent: 'amber' as const },
  { id: 'cos', name: 'Chief of Staff', role: 'Dex', active: true, accent: 'amber' as const },
  { id: 'product', name: 'Product', role: 'Requirements, specs, user stories', active: true, accent: 'purple' as const },
  { id: 'design', name: 'Design', role: 'UI/UX, wireframes, components', active: false, accent: 'purple' as const },
  { id: 'engineering', name: 'Engineering', role: 'Implementation, code, tests', active: true, accent: 'purple' as const },
  { id: 'qa', name: 'QA', role: 'Test plans, edge cases, regression', active: false, accent: 'purple' as const },
  { id: 'ops', name: 'Ops', role: 'Deployment, monitoring, infra', active: false, accent: 'purple' as const },
  { id: 'marketing', name: 'Marketing', role: 'Landing pages, copy, launch', active: false, accent: 'purple' as const },
]

export default function OrgChart() {
  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description="Company structure and department status"
      />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {departments.map((dept) => (
          <Card
            key={dept.id}
            accent={dept.accent}
            glow={dept.active}
            className="relative"
          >
            <CardContent>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-text-primary">{dept.name}</h3>
                <Badge
                  variant={dept.active ? 'green' : 'default'}
                  dot
                >
                  {dept.active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <p className="text-xs text-text-tertiary">{dept.role}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </PageContainer>
  )
}
