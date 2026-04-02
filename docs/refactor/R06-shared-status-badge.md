# R06: Shared StatusBadge Component

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s): 5+ files duplicate inline status-to-badge-variant mappings (audit Section 5.10)
- Violations: The same `status === 'active' ? 'success' : status === 'idle' ? 'warning' : 'default'` ternary pattern (and more elaborate variants) appear in:

| File | Line | Context |
|------|------|---------|
| `src/pages/Sessions.tsx` | 45 | Session status badge: `active` -> `success`, `idle` -> `warning`, default |
| `src/pages/Dashboard.tsx` | 547 | Session status badge: same mapping |
| `src/pages/Chat.tsx` | 1691 | Session status badge: same mapping |
| `src/components/project/PipelineLogDialog.tsx` | 174-188 | Pipeline run status: `running` -> `success`, `failed` -> `destructive`, `cancelled` -> `warning`, `completed` -> `success`, default |
| `src/pages/Projects.tsx` | 17-23 | Project status mapping: `active` -> `success`, `paused` -> `warning`, `archived` -> `secondary`, etc. |
| `src/pages/ProjectDetail.tsx` | (throughout) | Task status: `done` -> `success`, `in_progress` -> `default`, `blocked` -> `destructive`, `queued` -> `secondary`, etc. |

## What To Do

1. Create `src/components/ui/StatusBadge.tsx`:
   ```tsx
   import { Badge, type BadgeVariant } from '@/components/ui/Badge'

   type StatusType = 'session' | 'task' | 'project' | 'pipeline'

   interface StatusBadgeProps {
     status: string
     type: StatusType
     className?: string
   }

   const SESSION_VARIANTS: Record<string, BadgeVariant> = {
     active: 'success',
     idle: 'warning',
     completed: 'default',
   }

   const TASK_VARIANTS: Record<string, BadgeVariant> = {
     done: 'success',
     in_progress: 'default',
     blocked: 'destructive',
     queued: 'secondary',
     failed: 'destructive',
     skipped: 'secondary',
   }

   const PROJECT_VARIANTS: Record<string, BadgeVariant> = {
     active: 'success',
     paused: 'warning',
     archived: 'secondary',
     completed: 'success',
   }

   const PIPELINE_VARIANTS: Record<string, BadgeVariant> = {
     running: 'success',
     completed: 'success',
     failed: 'destructive',
     cancelled: 'warning',
   }

   const TYPE_MAP: Record<StatusType, Record<string, BadgeVariant>> = {
     session: SESSION_VARIANTS,
     task: TASK_VARIANTS,
     project: PROJECT_VARIANTS,
     pipeline: PIPELINE_VARIANTS,
   }

   export function StatusBadge({ status, type, className }: StatusBadgeProps) {
     const variants = TYPE_MAP[type]
     const variant = variants[status] ?? 'default'
     return <Badge variant={variant} className={className}>{status}</Badge>
   }
   ```
2. Check the `Badge` component at `src/components/ui/Badge.tsx` (68 lines) to confirm the available variant names. The `BadgeVariant` type should be exported from `Badge.tsx` -- if it isn't, export it. Common variants: `default`, `success`, `warning`, `destructive`, `secondary`.

3. In `src/pages/Sessions.tsx` (line 45):
   - Replace the inline `<Badge variant={status === 'active' ? 'success' : ...}>{status}</Badge>` with `<StatusBadge status={status} type="session" />`.
   - Add `import { StatusBadge } from '@/components/ui/StatusBadge'`.
   - Remove the `Badge` import if no longer used directly.

4. In `src/pages/Dashboard.tsx` (line 547):
   - Replace the inline session status badge with `<StatusBadge status={status} type="session" />`.
   - Add the import.

5. In `src/pages/Chat.tsx` (line 1691):
   - Replace the inline session status badge with `<StatusBadge status={status} type="session" />`.
   - Add the import.

6. In `src/components/project/PipelineLogDialog.tsx` (lines 174-188):
   - Replace the pipeline status badge mapping with `<StatusBadge status={run.status} type="pipeline" />`.
   - Add the import.

7. In `src/pages/Projects.tsx` (lines 17-23):
   - Replace the project status badge mapping with `<StatusBadge status={project.status} type="project" />`.
   - Add the import.

8. In `src/pages/ProjectDetail.tsx` (multiple locations):
   - Search for inline `<Badge variant={...status...}` patterns related to task status.
   - Replace with `<StatusBadge status={task.status} type="task" />`.
   - Add the import.

9. Export `StatusBadge` from `src/components/ui/index.ts`.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/ui/StatusBadge.tsx` | Shared status-to-badge-variant mapping for session, task, project, and pipeline statuses | ~60 |

## Files Modified
| File | Change |
|------|--------|
| `src/components/ui/Badge.tsx` | Export `BadgeVariant` type (if not already exported) |
| `src/components/ui/index.ts` | Add `StatusBadge` export |
| `src/pages/Sessions.tsx` | Replace inline badge variant mapping (line 45) with `<StatusBadge>` |
| `src/pages/Dashboard.tsx` | Replace inline badge variant mapping (line 547) with `<StatusBadge>` |
| `src/pages/Chat.tsx` | Replace inline badge variant mapping (line 1691) with `<StatusBadge>` |
| `src/components/project/PipelineLogDialog.tsx` | Replace inline badge variant mapping (lines 174-188) with `<StatusBadge>` |
| `src/pages/Projects.tsx` | Replace inline badge variant mapping (lines 17-23) with `<StatusBadge>` |
| `src/pages/ProjectDetail.tsx` | Replace inline task status badge mappings with `<StatusBadge>` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Sessions page: status badges show correct colors (green for active, amber for idle)
- [ ] Dashboard: session status badges render correctly
- [ ] Chat page: session status badges render correctly
- [ ] Pipeline log dialog: pipeline run status badges show correct colors (green for running/completed, red for failed, amber for cancelled)
- [ ] Projects page: project status badges render correctly
- [ ] Project detail: task status badges render correctly
- [ ] No remaining inline `status === 'active' ? 'success'` ternary chains for these entity types

## Notes
- The variant mapping records should be comprehensive. Before finalizing, grep for all unique status values used across the codebase for each entity type. Some statuses may exist in the data but not be covered by the current inline mappings (they'd fall through to `'default'`).
- The `Badge` component may use different variant names than `success`/`warning`/`destructive`. Check `Badge.tsx` to confirm. If the variants are named differently (e.g. `green`/`amber`/`red`), update the mapping records accordingly.
- Some call sites may customize the badge text beyond just the raw status string (e.g. capitalizing, or showing "In Progress" instead of "in_progress"). If so, add an optional `label` prop to `StatusBadge` that overrides the displayed text. If all current sites just display the raw status, this can be added later.
- The `ProjectDetail.tsx` task status mappings may be more nuanced (involving `status_reason` or other context). Only replace the straightforward `status -> variant` mappings in this pass; leave complex conditional rendering for the ProjectDetail decomposition refactor.
