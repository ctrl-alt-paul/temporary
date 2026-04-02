# R01: Types Cleanup & Consolidation

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R10, R20, R21, R22, R23

## Current State
- File(s): `src/types/index.ts` (181 lines)
- Violations: 28 `as any` casts (audit Section 3), 11 inline type definitions scattered across page/component files (audit Section 3 "Inline Type Definitions"). The `Task` and `Project` types are missing fields that the backend returns, forcing ~20 `as any` casts in `ProjectDetail.tsx` alone.

## What To Do

### Part A: Extend `Task` and `Project` types

1. Open `src/types/index.ts`.
2. Add a `Task` interface with the missing fields that currently cause `as any` casts in `ProjectDetail.tsx`:
   ```ts
   export interface Task {
     id: string
     project_id: string
     title: string
     description?: string
     stage: string
     status: string
     sort_order?: number
     status_reason?: string        // ProjectDetail.tsx:853,855
     engine_override?: string      // ProjectDetail.tsx:860
     model_override?: string       // ProjectDetail.tsx:860
     started_at?: string           // ProjectDetail.tsx:1334
     last_session_key?: string     // ProjectDetail.tsx:1396
     last_attempt?: number         // ProjectDetail.tsx:1407
     created_at?: string
     updated_at?: string
   }
   ```
3. Add a `Project` interface with missing fields:
   ```ts
   export interface Project {
     id: string
     name: string
     slug?: string                  // ProjectDetail.tsx:2161
     stage: string
     status: string
     github_repo?: string           // ProjectDetail.tsx:2158
     github_push_enabled?: boolean  // ProjectDetail.tsx:2159
     github_push_pending?: boolean  // ProjectDetail.tsx:2160
     tasks?: Task[]
     created_at?: string
     updated_at?: string
   }
   ```
4. After adding these types, remove `as any` casts in `ProjectDetail.tsx` at lines: 853, 855, 860, 1334, 1396, 1407, 2158, 2159, 2160, 2161. Replace `(task as any).status_reason` with `task.status_reason`, etc.
5. Also remove `as any` at `StageSettingsDialog.tsx:96` (`data?.project as any`) by typing the query return properly.

### Part B: Move 11 inline type definitions to `src/types/`

6. Create `src/types/devops.ts` and move from `pages/DevOps.tsx`:
   - `interface PR` (line 14)
   - `interface GitStatus` (line 20)
   - `interface Project` (line 32) -- rename to `DevOpsProject` to avoid conflict with the pipeline `Project` type
7. Create `src/types/analytics.ts` and move from `pages/Analytics.tsx`:
   - `interface ProjectSummary` (line 18)
8. Add to `src/types/index.ts` and move from `pages/Chat.tsx`:
   - `interface PendingAttachment` (line 191)
   - `interface QueuedMessage` (line 199)
9. Create `src/types/pipeline.ts` and move from `components/project/PipelineLogDialog.tsx`:
   - `interface LogEntry` (line 15) -- rename to `PipelineLogEntry` to avoid conflict with existing `LogEntry` in `types/index.ts`
   - `interface PipelineRun` (line 46)
10. Create `src/types/cli.ts` and move from `components/project/CliSessionDialog.tsx`:
    - `interface CliEvent` (line 15)
    - `interface AttemptInfo` (line 38)
    - `interface DisplayItem` (line 87)
11. Update all imports in the source files to reference the new type locations.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/types/devops.ts` | DevOps-specific types (PR, GitStatus, DevOpsProject) | ~35 |
| `src/types/analytics.ts` | Analytics types (ProjectSummary) | ~15 |
| `src/types/pipeline.ts` | Pipeline types (PipelineLogEntry, PipelineRun) | ~45 |
| `src/types/cli.ts` | CLI session types (CliEvent, AttemptInfo, DisplayItem) | ~35 |

## Files Modified
| File | Change |
|------|--------|
| `src/types/index.ts` | Add `Task`, `Project`, `PendingAttachment`, `QueuedMessage` interfaces |
| `src/pages/ProjectDetail.tsx` | Remove ~20 `as any` casts at lines 853, 855, 860, 885, 1334, 1396, 1407, 2112, 2158-2161; import `Task`, `Project` from `@/types` |
| `src/components/project/StageSettingsDialog.tsx` | Remove `as any` at line 96; type project query result |
| `src/pages/DevOps.tsx` | Remove inline `PR`, `GitStatus`, `Project` interfaces (lines 14-43); import from `@/types/devops` |
| `src/pages/Analytics.tsx` | Remove inline `ProjectSummary` interface (line 18); import from `@/types/analytics` |
| `src/pages/Chat.tsx` | Remove inline `PendingAttachment` (line 191), `QueuedMessage` (line 199); import from `@/types` |
| `src/components/project/PipelineLogDialog.tsx` | Remove inline `LogEntry` (line 15), `PipelineRun` (line 46); import from `@/types/pipeline` |
| `src/components/project/CliSessionDialog.tsx` | Remove inline `CliEvent` (line 15), `AttemptInfo` (line 38), `DisplayItem` (line 87); import from `@/types/cli` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -r "as any" src/pages/ProjectDetail.tsx` count drops from 18 to ~5 (remaining ones unrelated to Task/Project fields)
- [ ] `grep -r "as any" src/components/project/StageSettingsDialog.tsx` returns 0
- [ ] No inline type definitions remain in pages listed above

## Notes
- The `Project` type in `src/types/index.ts` will need additional fields beyond the ones listed (e.g. `brief`, `chat_model`, `default_model`). Only add fields that are currently causing `as any` casts in this pass; further fields can be added as other refactors proceed.
- The existing `LogEntry` in `types/index.ts` is for gateway logs; the pipeline `LogEntry` in `PipelineLogDialog.tsx` has a completely different shape (~30 fields). Use `PipelineLogEntry` to avoid collision.
- Some `as any` casts in `ProjectDetail.tsx` (like lines 2112 `project={project as any}`) may require typing component props properly -- that depends on the component's prop interface. Type what you can; leave a `// TODO` for casts that need prop interface changes in downstream components.
