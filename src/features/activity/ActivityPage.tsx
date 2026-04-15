/**
 * Activity page — standalone surface at /activity (07e).
 *
 * Renders the reusable ActivityFeed component at full page width with built-in
 * filters. Cross-project audit_log stream (tasks, gates, deliverables, proposals,
 * scans). In Phase B, Dex HQ embeds the same component in its right-panel
 * Activity tab via `<ActivityFeed showFilters={false} filters={{...}} />`.
 *
 * NOTE: the previous ActivityPage showed gateway/system logs via tailLogs().
 * Those logs are narrow operational telemetry (subsystem-level events) — kept
 * available via the System Dashboard. This page is now the cross-project
 * event stream the calendar/dashboard plumbing actually surfaces.
 *
 * @module features/activity/ActivityPage
 */
import { PageContainer, PageHeader } from '@/components/layout'
import { ActivityFeed } from '@/components/activity/ActivityFeed'

export default function ActivityPage(): JSX.Element {
  return (
    <PageContainer>
      <PageHeader
        title="Activity"
        description="Cross-project event stream — tasks, gates, deliverables, proposals, scans."
      />
      {/* Constrain feed to the page chrome so its internal scroll triggers
          (load-older button + paginated list) work without a page scrollbar. */}
      <div className="h-[calc(100vh-200px)] min-h-[420px]">
        <ActivityFeed pollInterval={10_000} />
      </div>
    </PageContainer>
  )
}
