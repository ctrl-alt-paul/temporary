# R26: Split DevOps.tsx

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R02, R14
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/DevOps.tsx` (630 lines)
- Violations: 3 inline type definitions (`PR` lines 14-18, `GitStatus` lines 20-30, `Project` lines 32-50) that should be in `src/types/`; 4 raw fetch API functions defined inline (lines 54-90); 4 inline sub-components (`StageBadge` lines 106-115, `StateIndicator` lines 117-133, `StateBadge` lines 135-141, `ToggleSwitch` lines 145-173); `LogsPanel` inline component (lines 177-210) with own `useQuery`; `StaticPreviewSection` inline component (lines 215-256) with raw `fetch` at line 219; `ProjectCard` 307-line component (lines 258-564) containing the bulk of the page logic; type assertions at lines 74 and 87 (`(data as { error?: string }).error`)

## What To Do

### Step 1: Extract types to types directory

1. **DevOps types** (lines 14-50, ~37 lines) -> `src/types/devops.ts`
   - `interface PR { number: number; title: string; url: string }` (lines 14-18)
   - `interface GitStatus { branch: string; lastCommitHash: string; lastCommitMessage: string; lastCommitDate: string; aheadBehind: { ahead: number; behind: number }; pullRequests: PR[]; hasUncommittedChanges: boolean; untrackedFiles: string[]; modifiedFiles: string[] }` (lines 20-30)
   - `interface Project { id: string; name: string; slug: string; stage: string; status: string; auto_start: boolean; state: 'running' | 'idle' | 'error'; stateLabel?: string; pid?: number; gitStatus?: GitStatus; lastActivity?: string }` (lines 32-50)
   - Export all as named exports

### Step 2: Extract service layer

2. **DevOps API functions** (lines 54-90, ~37 lines) -> `src/services/DevOpsService.ts`
   - `fetchProjects(): Promise<Project[]>` (lines 54-58) — GET `/api/devops/projects`
   - `fetchProjectLogs(id: string): Promise<LogEntry[]>` (lines 60-64) — GET `/api/devops/projects/${id}/logs`
   - `serviceAction(id: string, action: string): Promise<{ error?: string }>` (lines 66-77) — POST `/api/devops/projects/${id}/action` with `{ action }`
   - `toggleAutoStart(id: string, enabled: boolean): Promise<{ error?: string }>` (lines 79-90) — POST `/api/devops/projects/${id}/auto-start` with `{ enabled }`
   - After R02: use shared `fetchJson` helper instead of raw `fetch`
   - Replace `(data as { error?: string }).error` casts at lines 74, 87 with proper response typing
   - Import `Project` type from `@/types/devops`

3. **StaticPreviewSection fetch** (line 219) -> Add to `DevOpsService.ts`
   - `fetchFileTree(projectId: string): Promise<FileTreeNode>` — GET `/api/pipeline/projects/${projectId}/files`
   - Replace raw `fetch` at line 219 in `StaticPreviewSection`

### Step 3: Extract reusable UI components

4. **ToggleSwitch** (lines 145-173, ~29 lines) -> `src/components/ui/ToggleSwitch.tsx`
   - Props: `{ checked: boolean; onChange: (checked: boolean) => void; label?: string; disabled?: boolean }`
   - Generic toggle switch component — **also duplicated as `Toggle` in `OrgChart.tsx` (lines 80-92)**
   - Renders animated switch with label, using framer-motion for the knob transition
   - This extraction enables both `DevOps.tsx` and `OrgChart.tsx` to share the same component

### Step 4: Extract DevOps-specific indicator components

5. **StageBadge** (lines 106-115, ~10 lines) -> `src/components/devops/StatusIndicators.tsx`
   - Props: `{ stage: string }`
   - Maps project stage to emoji + label badge
   - Uses `Badge` from `@/components/ui`

6. **StateIndicator** (lines 117-133, ~17 lines) -> co-locate in `src/components/devops/StatusIndicators.tsx`
   - Props: `{ state: 'running' | 'idle' | 'error'; label?: string; pid?: number }`
   - Renders colored dot indicator with state label and optional PID
   - Uses Tailwind animation for running state pulse

7. **StateBadge** (lines 135-141, ~7 lines) -> co-locate in `src/components/devops/StatusIndicators.tsx`
   - Props: `{ state: 'running' | 'idle' | 'error' }`
   - Simplified badge variant of state indicator
   - Uses `Badge` from `@/components/ui`

### Step 5: Extract LogsPanel

8. **LogsPanel** (lines 177-210, ~34 lines) -> `src/components/devops/LogsPanel.tsx`
   - Props: `{ projectId: string; open: boolean; onClose: () => void }`
   - Has own `useQuery` (lines 178-182): `queryKey: ['devops-logs', projectId], queryFn: () => fetchProjectLogs(projectId), staleTime: 10000`
   - Renders: collapsible log panel with monospace text, timestamps, auto-refresh
   - Import `fetchProjectLogs` from `@/services/DevOpsService`
   - Uses `ChevronDown` icon, `Card`, `CardContent` from `@/components/ui`

### Step 6: Extract StaticPreviewSection

9. **StaticPreviewSection** (lines 215-256, ~42 lines) -> `src/components/devops/StaticPreviewSection.tsx`
   - Props: `{ projectId: string }`
   - Has own `useQuery` (lines 216-225): `queryKey: ['file-tree-preview', projectId], queryFn: () => fetchFileTree(projectId), staleTime: 30000`
   - Renders: collapsible file tree preview with folder/file icons
   - Import `fetchFileTree` from `@/services/DevOpsService`

### Step 7: Slim down ProjectCard

10. **ProjectCard** (lines 258-564, ~307 lines) remains in `src/components/devops/ProjectCard.tsx`
    - Props: `{ project: Project }`
    - Has `useQueryClient` (line 261), 2 `useMutation` hooks:
      - `serviceAction` mutation (lines 265-273)
      - `toggleAutoStart` mutation (lines 275-283)
    - Internal state: `logsOpen` (line 259), `actionError` (line 260)
    - Renders: project header with state indicator, stage badge, git status section (branch, commit, PRs), action buttons (start/stop/restart), auto-start toggle, logs panel, static preview
    - Import: `StageBadge`, `StateIndicator`, `StateBadge` from `@/components/devops/StatusIndicators`
    - Import: `ToggleSwitch` from `@/components/ui/ToggleSwitch`
    - Import: `LogsPanel` from `@/components/devops/LogsPanel`
    - Import: `StaticPreviewSection` from `@/components/devops/StaticPreviewSection`
    - Import: `serviceAction`, `toggleAutoStart` from `@/services/DevOpsService`
    - After sub-component extraction, `ProjectCard` reduces to ~200 lines (action handlers, git status rendering, layout)

### Step 8: Simplify the main DevOps page

11. After all extractions, `DevOps.tsx` should contain:
    - Imports for `ProjectCard` and service functions
    - The main `DevOps` component (lines 568-629, ~62 lines) with:
      - `useQueryClient` (line 569)
      - `useQuery` for `devops-projects` (lines 571-575, `refetchInterval: 30000`)
      - Loading skeleton, error state, empty state
      - Project cards grid using `ProjectCard`
    - Estimated ~70-80 lines after extraction

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/types/devops.ts` | `PR`, `GitStatus`, `Project` type definitions | ~40 |
| `src/services/DevOpsService.ts` | `fetchProjects`, `fetchProjectLogs`, `serviceAction`, `toggleAutoStart`, `fetchFileTree` | ~50 |
| `src/components/ui/ToggleSwitch.tsx` | Reusable animated toggle switch (shared with OrgChart) | ~35 |
| `src/components/devops/StatusIndicators.tsx` | `StageBadge`, `StateIndicator`, `StateBadge` | ~40 |
| `src/components/devops/LogsPanel.tsx` | Expandable project logs panel | ~40 |
| `src/components/devops/StaticPreviewSection.tsx` | File tree preview section | ~45 |
| `src/components/devops/ProjectCard.tsx` | Individual project card with actions, git status, logs | ~210 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/DevOps.tsx` | Remove ~550 lines of extracted code; add imports; reduce to ~80 lines |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] DevOps page loads with project cards
- [ ] Project cards show correct state indicator (running/idle/error with pulse animation)
- [ ] Project cards show correct stage badge with emoji
- [ ] Git status section renders: branch name, last commit, ahead/behind counts
- [ ] Pull requests list renders with external links
- [ ] Start/Stop/Restart action buttons work and trigger query invalidation
- [ ] Auto-start toggle works with animation and persists
- [ ] Logs panel expands/collapses with correct log entries
- [ ] Static preview section shows file tree
- [ ] Error states display correctly (action errors, connection errors)
- [ ] Auto-refresh at 30s interval continues working
- [ ] `ToggleSwitch` component works identically to the previous inline version

## Notes
- **R02 (apiClient)** should be done first to provide the shared `fetchJson` helper for `DevOpsService.ts`. Without it, each function will need its own `fetch` + JSON parse + error handling.
- **R14 (Modal XL)** is a soft dependency — `LogsPanel` could benefit from a modal variant for full-screen log viewing.
- The `ToggleSwitch` extraction is a cross-file win: both `DevOps.tsx` (line 145) and `OrgChart.tsx` (line 80, named `Toggle`) implement the same animated switch. The extracted component unifies both. R27 (OrgChart split) should import from this shared location.
- `ProjectCard` at 307 lines is itself substantial, but after extracting `LogsPanel` (~34 lines), `StaticPreviewSection` (~42 lines), and the indicator components (~34 lines), it drops to ~200 lines which is acceptable.
- The type assertions at lines 74 and 87 (`(data as { error?: string }).error`) exist because the raw `fetch` response isn't typed. After extracting to `DevOpsService.ts` with proper return types, these casts are eliminated.
- The `Project` interface in `DevOps.tsx` (lines 32-50) has a `state` field typed as `'running' | 'idle' | 'error'` — this is DevOps-specific and distinct from the `Project` type in `ProjectService.ts`. Name it `DevOpsProject` in `types/devops.ts` if there's a naming conflict.
