/**
 * ProjectSettingsPanel — unified per-project configuration surface.
 *
 * Seven pills (General, Engine pins, QA, Notifications, Reports,
 * Integrations, Danger zone) replace the old StageSettingsDialog +
 * Dex HQ Projects tab. Mounted from two places:
 *   - P2a: project detail page (Settings button) — replaces
 *     StageSettingsDialog at ProjectDetailPage.tsx:568-570.
 *   - P2c: Dex HQ project-chat header (gear icon, not shipped yet).
 *
 * Panel is container-agnostic: callers wrap in <Modal> (P2a) or a
 * slide-out drawer / modal (P2c decides). Tabs + auto-save per section
 * match the DexSettingsPage pattern.
 *
 * Spec: docs/dex/phase-2-projects-settings/02-panel-architecture.md,
 *       docs/dex/phase-2-projects-settings/03-pills.md.
 * @module features/project/settings/ProjectSettingsPanel
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs'
import { getProjectDetail } from '@/services/ProjectService'
import { StageSettingsDialog } from '@/features/project/StageSettingsDialog'
import { GeneralSection } from './sections/GeneralSection'
import { EnginePinsSection } from './sections/EnginePinsSection'
import { QaSection } from './sections/QaSection'
import { NotificationsSection } from './sections/NotificationsSection'
import { ReportsSection } from './sections/ReportsSection'
import { IntegrationsSection } from './sections/IntegrationsSection'
import { DangerZoneSection } from './sections/DangerZoneSection'
import { PresetBar } from './presets/PresetBar'

interface Props {
  projectId: string
  onClose?: () => void
}

export function ProjectSettingsPanel({ projectId, onClose }: Props) {
  const [showLegacy, setShowLegacy] = useState(false)

  const projectQuery = useQuery({
    queryKey: ['project-detail', projectId],
    queryFn: () => getProjectDetail(projectId),
    staleTime: 10_000,
  })
  const project = projectQuery.data?.project ?? null

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="flex items-start justify-between px-1 pb-3 border-b border-border shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-text-primary">Project settings</h2>
          {project && (
            <p className="text-[10px] text-text-tertiary mt-0.5">
              {project.name} · stage <span className="text-accent-cyan">{project.stage}</span>
            </p>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[36px] min-w-[36px] rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors flex items-center justify-center"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Preset bar — P2b sticky row of 4 workflow bundles. Opens a
          preview-diff modal on click; modal handles the apply + cache
          invalidation across every pill. */}
      <PresetBar projectId={projectId} />

      {/* Tabs */}
      <Tabs defaultValue="general" className="flex-1 flex flex-col min-h-0 pt-3">
        <TabsList className="shrink-0 flex-wrap justify-start">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="engine">Engine pins</TabsTrigger>
          <TabsTrigger value="qa">QA</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="danger">Danger zone</TabsTrigger>
        </TabsList>
        <div className="flex-1 overflow-y-auto pt-4 min-h-0 -mx-1 px-1">
          <TabsContent value="general"><GeneralSection projectId={projectId} /></TabsContent>
          <TabsContent value="engine"><EnginePinsSection projectId={projectId} /></TabsContent>
          <TabsContent value="qa"><QaSection projectId={projectId} /></TabsContent>
          <TabsContent value="notifications"><NotificationsSection projectId={projectId} /></TabsContent>
          <TabsContent value="reports"><ReportsSection projectId={projectId} /></TabsContent>
          <TabsContent value="integrations"><IntegrationsSection projectId={projectId} /></TabsContent>
          <TabsContent value="danger"><DangerZoneSection projectId={projectId} /></TabsContent>
        </div>
      </Tabs>

      {/* Footer */}
      <div className="flex items-center justify-between pt-3 mt-3 border-t border-border shrink-0 text-[10px] text-text-tertiary">
        <span>Auto-save on change</span>
        <button
          type="button"
          onClick={() => setShowLegacy(true)}
          className="text-accent-cyan/70 hover:text-accent-cyan transition-colors"
          title="Temporary escape hatch for cross-checking against the old dialog. Removed at P2e."
        >
          Open legacy dialog (removed at P2e)
        </button>
      </div>

      {/* Legacy escape hatch — renders only when CEO clicks the footer link. */}
      {showLegacy && (
        <StageSettingsDialog
          open={showLegacy}
          projectId={projectId}
          onClose={() => setShowLegacy(false)}
        />
      )}
    </div>
  )
}
