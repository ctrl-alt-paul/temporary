/**
 * Org Chart — visual company tree: CEO → Dex → Departments
 * Rich department cards with agent info, capabilities, and config modal.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/layout'
import { Crown, Brain } from 'lucide-react'
import { listDepartments } from '@/services/DepartmentService'
import type { Department } from '@/services/DepartmentService'
import { VLine, Dot } from '@/features/org-chart/OrgChartDecorations'
import { LeaderCard } from '@/features/org-chart/LeaderCard'
import { DepartmentCard } from '@/features/org-chart/DepartmentCard'
import { ConfigModal } from '@/features/org-chart/ConfigModal'

// ─── Main Page ──────────────────────────────────────────────────────────

export default function OrgChart() {
  const [configDept, setConfigDept] = useState<Department | null>(null)

  const { data: depts, isLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: listDepartments,
    refetchInterval: 60000,
  })


  const departmentsList = depts ?? []
  const activeCount = departmentsList.filter(d => d.is_active).length

  // Split into rows of 3
  const topRow = departmentsList.slice(0, 3)
  const bottomRow = departmentsList.slice(3)

  return (
    <PageContainer>
      <PageHeader
        title="Org Chart"
        description={`${activeCount} of ${departmentsList.length} departments active`}
      />

      <div className="space-y-0 pb-8">
        {/* ── CEO ── */}
        <LeaderCard
          name="Paul" role="Founder & CEO"
          subtitle="Vision, priorities, product direction, approvals"
          icon={Crown}
          iconBg="bg-accent-amber"
          badgeColour="bg-accent-amber/15 text-accent-amber border-accent-amber/30"
        />
        <VLine h={48} />
        <Dot />
        <VLine h={24} />

        {/* ── Dex ── */}
        <LeaderCard
          name="Dex" role="Chief of Staff"
          subtitle="Orchestration, routing, quality control, memory"
          icon={Brain}
          iconBg="bg-accent-cyan"
          badgeColour="bg-accent-cyan/15 text-accent-cyan border-accent-cyan/30"
          model="anthropic/claude-sonnet-4-6"
        />
        <VLine h={48} />
        <Dot />
        <VLine h={16} />

        {/* ── Departments label ── */}
        <div className="flex justify-center">
          <span className="px-5 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/25">
            Departments
          </span>
        </div>

        {/* ── Horizontal fan-out bar ── */}
        <div className="flex justify-center mt-3">
          <div className="relative" style={{ width: '90%', maxWidth: '1100px' }}>
            <div className="w-full h-px" style={{ borderTop: '2px dashed rgba(0, 229, 255, 0.2)' }} />
            {/* Endpoint dots */}
            <div className="absolute -left-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
            <div className="absolute -right-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
            {/* Center dot */}
            <div className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
          </div>
        </div>

        {/* ── Department Cards — Top Row ── */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mt-0 px-2">
            {[0, 1, 2].map(i => <div key={i} className="animate-pulse rounded-xl bg-bg-tertiary h-72" />)}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-0 mt-0 px-2">
              {topRow.map(dept => (
                <DepartmentCard key={dept.id} dept={dept} onConfigOpen={() => setConfigDept(dept)} />
              ))}
            </div>

            {/* Connection between rows */}
            {bottomRow.length > 0 && (
              <>
                <div className="flex justify-center mt-2">
                  <div className="relative" style={{ width: '90%', maxWidth: '1100px' }}>
                    <div className="w-full h-px" style={{ borderTop: '2px dashed rgba(0, 229, 255, 0.2)' }} />
                    <div className="absolute -left-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                    <div className="absolute -right-1.5 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                    <div className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3.5 h-3.5 rounded-full border-2 border-accent-cyan/40 bg-accent-cyan/15" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-0 mt-0 px-2">
                  {bottomRow.map(dept => (
                    <DepartmentCard key={dept.id} dept={dept} onConfigOpen={() => setConfigDept(dept)} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Config modal */}
      {configDept && (
        <ConfigModal
          dept={configDept}
          onClose={() => setConfigDept(null)}
        />
      )}
    </PageContainer>
  )
}
