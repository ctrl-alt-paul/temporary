# R25: Split Dashboard.tsx

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R03, R06, R15
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/Dashboard.tsx` (647 lines)
- Violations: 7 utility/helper functions defined inline at top of file (lines 25-98); `LOG_LEVEL_STYLES` constant (lines 100-105); `LogEntryRow` inline sub-component (lines 111-146); `CEODashboard` inline sub-component (lines 152-426, **274 lines**) with 4 `useQuery` hooks; `SystemDashboard` inline sub-component (lines 432-603, **171 lines**) with 4 `useQuery` hooks; `StatCard` defined inside `SystemDashboard` (lines 452-466); duplicate `formatTokens` function (line 50) — canonical version exists at `ui/format.ts:89`; 3 `: any` violations at lines 347, 452-453

## What To Do

### Step 1: Remove duplicate formatTokens

1. **formatTokens** (lines 50-54, ~5 lines) -> Delete and import from `@/ui/format`
   - Identical copy of the canonical `formatTokens` at `ui/format.ts:89`
   - Replace `formatTokens(...)` calls with import: `import { formatTokens } from '@/ui/format'`
   - This is one of 5 duplicates addressed by R03

### Step 2: Extract utility functions

2. **Dashboard helpers** (lines 25-98, ~74 lines) -> `src/utils/dashboardUtils.ts`
   - `sessionAgentId(session: Session): string | null` (lines 25-29) — extracts agent ID from session metadata
   - `enrichAgentsWithSessions(agents: Agent[], sessions: Session[]): EnrichedAgent[]` (lines 31-48) — joins agents with their active sessions
   - `formatLogMessage(entry: LogEntry): string` (lines 56-63) — formats log entry for display
   - `extractErrorMessage(entry: LogEntry): string | null` (lines 65-69) — pulls error message from log metadata
   - `formatLogSummary(entry: LogEntry): string` (lines 71-98) — creates one-line summary from structured log entry
   - Export all as named exports
   - Import types `Agent`, `Session`, `LogEntry` from `@/types`

3. **LOG_LEVEL_STYLES** (lines 100-105, ~6 lines) -> co-locate in `src/utils/dashboardUtils.ts`
   - `Record<string, string>` mapping log levels to Tailwind text colour classes
   - Used by `LogEntryRow` and `SystemDashboard`

### Step 3: Extract LogEntryRow

4. **LogEntryRow** (lines 111-146, ~36 lines) -> `src/components/dashboard/LogEntryRow.tsx`
   - Props: `{ entry: LogEntry; expanded: boolean; onToggle: () => void }`
   - Internal state: `copied` (useState, line 112)
   - Renders: log level badge, formatted message, expandable JSON detail, copy-to-clipboard button
   - Uses `LOG_LEVEL_STYLES` from `@/utils/dashboardUtils`
   - Uses `formatLogMessage`, `extractErrorMessage` from `@/utils/dashboardUtils`
   - Uses `formatTime` from `@/services` (already imported)
   - Uses `ChevronDown`, `ChevronRight`, `Copy`, `Check` icons

### Step 4: Extract CEODashboard

5. **CEODashboard** (lines 152-426, ~274 lines) -> `src/components/dashboard/CEODashboard.tsx`
   - Props: none (self-contained with own queries)
   - Has 4 `useQuery` hooks:
     - `statsQuery` (line 156): `queryKey: ['dashboard-stats'], queryFn: getDashboardStats, refetchInterval: 30000`
     - `approvalsQuery` (line 157): `queryKey: ['dashboard-approvals'], queryFn: getPendingApprovals, refetchInterval: 15000`
     - `activityQuery` (line 158): `queryKey: ['dashboard-activity'], queryFn: getRecentActivity, refetchInterval: 30000`
     - `gatesQuery` (line 159): `queryKey: ['dashboard-gates'], queryFn: getPendingGates, refetchInterval: 15000`
   - Uses `useQueryClient` for invalidation after gate approve/reject
   - Uses `useNavigate` for linking to project detail pages
   - Contains `pendingGates.map((gate: any) =>` at line 347 — type with proper `Gate` type from `TaskService`
   - Renders: stats cards grid, pending approvals section, pending gates section (with approve/reject buttons), recent activity feed
   - After R06: use `StatusBadge` for project/task status rendering
   - After R15: use `ErrorCard` for error states, `CardSkeleton` for loading
   - Import service functions: `getDashboardStats`, `getPendingApprovals`, `getRecentActivity` from `@/services/ProjectService`
   - Import `getPendingGates`, `approveGate`, `rejectGate` from `@/services/TaskService`
   - Import `approveBrief` from `@/services/IdeasService`

### Step 5: Extract StatCard

6. **StatCard** (lines 452-466, ~15 lines) -> `src/components/dashboard/StatCard.tsx`
   - Currently defined inside `SystemDashboard`
   - Props: `{ icon: React.ComponentType; iconBg: string; value: number | string; label: string; error?: unknown; children?: React.ReactNode }`
   - Replace `icon: any` at line 452 with `icon: React.ComponentType<{ className?: string }>` (fixes `: any` violation)
   - Renders: card with icon, value, label, optional error state, optional children
   - Generic enough to be reused across pages

### Step 6: Extract SystemDashboard

7. **SystemDashboard** (lines 432-603, ~171 lines) -> `src/components/dashboard/SystemDashboard.tsx`
   - Props: none (self-contained with own queries)
   - Uses `useGatewayStatus()` hook (line 433)
   - Has 4 `useQuery` hooks:
     - `agentsData` (line 435): `queryKey: ['agents'], queryFn: getAgents, enabled: isConnected, refetchInterval: 60000`
     - `sessionsData` (line 436): `queryKey: ['sessions'], queryFn: listSessions, enabled: isConnected, refetchInterval: 60000`
     - `cronData` (line 437): `queryKey: ['cronJobs'], queryFn: listCronJobs, enabled: isConnected, refetchInterval: 120000`
     - `logsData` (line 438): `queryKey: ['logs'], queryFn: () => tailLogs(50), enabled: isConnected, refetchInterval: 15000`
   - Internal state: `expandedLog` (line 488), `expandedIssue` (line 489)
   - Renders: connection status, agent stats (using `StatCard`), enriched agent list with sessions, cron jobs summary, recent logs using `LogEntryRow`
   - Uses `enrichAgentsWithSessions` from `@/utils/dashboardUtils`
   - Uses `formatLogSummary` from `@/utils/dashboardUtils`
   - Import `StatCard` from `@/components/dashboard/StatCard`
   - Import `LogEntryRow` from `@/components/dashboard/LogEntryRow`
   - Import service functions: `getAgents`, `listSessions`, `listCronJobs`, `tailLogs` from `@/services`

### Step 7: Simplify the main Dashboard component

8. After all extractions, `Dashboard.tsx` should contain:
   - Imports for `CEODashboard`, `SystemDashboard`
   - The main `Dashboard` component with:
     - State: `tab` (useState, line 610: `'ceo' | 'system'`)
     - Tab bar rendering (CEO Dashboard / System Dashboard toggle)
     - Conditional rendering of `CEODashboard` or `SystemDashboard` based on `tab`
   - Estimated ~60-80 lines after extraction

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/utils/dashboardUtils.ts` | `sessionAgentId`, `enrichAgentsWithSessions`, `formatLogMessage`, `extractErrorMessage`, `formatLogSummary`, `LOG_LEVEL_STYLES` | ~80 |
| `src/components/dashboard/LogEntryRow.tsx` | Expandable log entry row with copy-to-clipboard | ~40 |
| `src/components/dashboard/CEODashboard.tsx` | CEO dashboard with stats, approvals, gates, activity feed | ~280 |
| `src/components/dashboard/StatCard.tsx` | Reusable stat card with icon, value, label | ~20 |
| `src/components/dashboard/SystemDashboard.tsx` | System dashboard with agents, sessions, cron, logs | ~175 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Dashboard.tsx` | Remove ~570 lines of extracted code; add imports; reduce to ~75 lines |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Dashboard page loads with CEO tab active by default
- [ ] CEO Dashboard: stats cards render with correct values
- [ ] CEO Dashboard: pending approvals list renders with approve/reject actions
- [ ] CEO Dashboard: pending gates section renders with approve/reject buttons
- [ ] CEO Dashboard: gate approve/reject triggers query invalidation and UI update
- [ ] CEO Dashboard: recent activity feed renders with correct relative timestamps
- [ ] CEO Dashboard: clicking project/task links navigates to correct detail page
- [ ] System Dashboard: connection status indicator shows gateway state
- [ ] System Dashboard: agent cards show enriched session data
- [ ] System Dashboard: cron jobs summary renders
- [ ] System Dashboard: logs section renders with expandable `LogEntryRow` items
- [ ] System Dashboard: copy-to-clipboard on log entries works
- [ ] Tab switching between CEO and System dashboards works
- [ ] Auto-refresh intervals continue working (15s for approvals/gates, 30s for stats/activity, 60s for agents/sessions)

## Notes
- **R03 (formatTokens dedup)** should be done first to remove the duplicate `formatTokens` at line 50. If not done, the extracted `CEODashboard` will carry the duplicate.
- **R06 (StatusBadge)** is a soft dependency — `CEODashboard` uses inline status-to-badge-variant mapping at line 347 that should use `StatusBadge`.
- **R15 (ErrorCard/EmptyState)** is a soft dependency — both dashboards would benefit from shared loading/error/empty components.
- The `CEODashboard` is the largest extraction (274 lines). It is self-contained with its own queries and mutations, making it a clean extraction.
- `StatCard` is currently defined inside `SystemDashboard` but is generic enough for reuse. Extracting it as a standalone component enables use in `CEODashboard` stats cards too.
- The `enrichAgentsWithSessions` helper (lines 31-48) joins agent data with session data to show which sessions are running on which agents. This is pure logic with no React dependencies — ideal for a utility file.
- The `formatLogSummary` helper (lines 71-98) has a 28-line switch/case for different log event types. It is specific to the dashboard's log display.
