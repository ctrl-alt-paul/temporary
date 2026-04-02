# R20: Split ProjectDetail.tsx

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R01, R08
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/ProjectDetail.tsx` (2261 lines)
- Violations: 17 inline sub-components defined inside a single page file; 38 type-safety violations (`: any` and `as any`); 16-prop drilling into `StageContent` (line 2132-2151); raw `fetch` calls for task run/abort/attempts/briefs (addressed by R08 prerequisite); 622-line `StageContent` sub-component with 12+ `useState` hooks and 8 mutations

## What To Do

### Step 1: Extract dialog components to `src/components/ui/`

1. **ConfirmDialog** (lines 46-76, ~30 lines) -> `src/components/ui/ConfirmDialog.tsx`
   - Move the `ConfirmDialog` function component and its inline prop types
   - Props: `{ open, title, message, confirmLabel?, confirmVariant?, onConfirm, onCancel }`
   - Uses: `Modal`, `Button` from `@/components/ui`
   - Export as named export

2. **InputDialog** (lines 78-114, ~36 lines) -> `src/components/ui/InputDialog.tsx`
   - Move the `InputDialog` function component
   - Props: `{ open, title, label, defaultValue?, onConfirm, onCancel }`
   - Uses: `Modal`, `Button`, `Input` from `@/components/ui`
   - Has internal `useState` for the input value
   - Export as named export

3. **NoticeDialog** (lines 116-143, ~27 lines) -> `src/components/ui/NoticeDialog.tsx`
   - Move the `NoticeDialog` function component
   - Props: `{ open, title, message, variant?, onClose }`
   - Uses: `Modal`, `Button`; renders variant-based icon (CheckCircle2 / AlertTriangle)
   - Export as named export

### Step 2: Extract config constants to `src/constants/projectStages.ts`

4. **Config constants** (lines 145-223, ~78 lines) -> `src/constants/projectStages.ts`
   - Move `PROJECT_STAGES` array (stage key, emoji, label, description)
   - Move `STATUS_CONFIG` object (status -> colour/icon mappings)
   - Move `TASK_STATUS_CONFIG` object (task status -> colour/icon mappings)
   - Move `TASK_TRANSITIONS: Record<string, { label, next, icon: any }[]>` (line 216)
   - All constants are pure data; no React dependencies except icon imports from `lucide-react`
   - Import icons at the top of the new file: `Play, Eye, Loader2, ThumbsUp, ThumbsDown, RotateCcw, CheckCircle2, AlertTriangle, Target, Users, Cpu, FolderOpen, ShieldAlert, Trophy, BookOpen, MessageSquare`

### Step 3: Extract timer components

5. **LastActivityLabel + ElapsedTimer** (lines 159-195, ~36 lines) -> `src/components/project/LastActivityLabel.tsx`
   - `ElapsedTimer` uses `useState` + `useEffect` with 1-second interval to show elapsed time
   - `LastActivityLabel` renders either `ElapsedTimer` or a relative-time string
   - Export both as named exports
   - Note: these are interleaved with constants in the source; extract carefully

### Step 4: Extract navigation components

6. **StageBreadcrumb** (lines 227-282, ~55 lines) -> `src/components/project/StageBreadcrumb.tsx`
   - Props: `{ stages, currentStage, projectStatus, onStageClick }`
   - Uses `PROJECT_STAGES` from `@/constants/projectStages` (extracted in step 2)
   - Uses `cn` from `@/lib/utils`, `Badge` from `@/components/ui`
   - Renders horizontal breadcrumb with stage icons, active indicator, click handling

### Step 5: Extract brief-related components

7. **BriefVersionCard** (lines 287-407, ~120 lines) -> `src/components/project/BriefVersionCard.tsx`
   - Props: `{ brief: any }` (note: `: any` violation at line 287 — type should be `Brief` after R01)
   - Renders brief content with sections: executive_summary, target_audience, core_requirements, success_metrics, risks, decisions
   - Uses `renderAssistantMarkdown` from `@/ui/markdown`, lucide icons
   - Contains `.risks.map((r: any, i: number)` at line 383 and `.decisions.map((d: any, i: number)` at line 397

8. **BriefStageViewer** (lines 409-476, ~67 lines) -> `src/components/project/BriefStageViewer.tsx`
   - Props: `{ brief: any }` (line 410 — `: any` violation)
   - Has own `useQuery` to fetch `/api/project-chat/${projectId}/briefs` (raw fetch at lines 417-426 — should use `getBriefVersions` from `ProjectChatService` after R08)
   - Internal state: `activeVersion` (useState)
   - Uses `BriefVersionCard` (import from step 7)
   - Contains `(b: any)` at lines 420, 435, 452

### Step 6: Extract task plan components

9. **TaskPlanPreview** (lines 480-540, ~60 lines) -> `src/components/project/TaskPlanPreview.tsx`
   - Props: `{ content: string; tasks?: any[] }` (line 484 — `: any[]` violation)
   - Parses embedded JSON from content using regex
   - Renders task list with status icons
   - Contains `plan.tasks.map((t: any, i: number)` at line 514

10. **ValidationResults** (lines 546-572, ~26 lines) -> `src/components/project/ValidationResults.tsx`
    - Props: `{ checks: ValidationCheck[] }`
    - Renders pass/fail list with icons
    - Import `ValidationCheck` type from `@/services/OrchestratorService`

11. **FileManifest** (lines 576-597, ~21 lines) -> `src/components/project/FileManifest.tsx`
    - Props: `{ files: FileManifestEntry[] }`
    - Renders file list with action indicators (created/modified/deleted)
    - Import `FileManifestEntry` type from `@/services/OrchestratorService`

### Step 7: Extract deliverable panel

12. **DeliverablePanel** (lines 601-769, ~168 lines) -> `src/components/project/DeliverablePanel.tsx`
    - Props: `{ taskId, projectId, onViewSession, onViewCliSession, onViewFiles }`
    - Has own `useQuery` calls: `getTaskDeliverable(taskId)`, raw fetch for `/api/tasks/${taskId}/attempts` (line 621-627 — should use `getTaskAttempts` from `TaskService` after R08)
    - Has own `useMutation` calls: `reviewDeliverable`, `approveEngineeringTask`, `rejectEngineeringTaskRevert`, `rejectEngineeringTaskNotes`
    - Internal tabbed UI (deliverable content, validation, files, review actions)
    - Uses `ValidationResults`, `FileManifest` (import from steps 10-11)
    - Uses `renderAssistantMarkdown` from `@/ui/markdown`

### Step 8: Extract task detail components

13. **TaskExpandedDetails** (lines 776-894, ~118 lines) -> `src/components/project/TaskExpandedDetails.tsx`
    - Lines 776-873: main component with edit mutation and form state
    - Lines 877-894: `renderEngineModelOptions` helper function (renders `<option>` / `<optgroup>` for engine/model dropdowns)
    - Props: task object, projectId, onClose, callbacks
    - Has `useMutation` for `updateTask`
    - Contains `as any` casts at lines 853, 855, 860 for `task.status_reason`, `task.engine_override`, `task.model_override` (fixed by R01)
    - Contains `(m: any)` at lines 878, 880, 891 for model option rendering

14. **EngineOverrideChips** (lines 901-978, ~78 lines) -> `src/components/project/EngineOverrideChips.tsx`
    - Props: `{ taskId, currentEngine?, currentModel? }`
    - Has own `useQuery` for `getEngineModels()`
    - Has own `useMutation` for `updateTask` to set engine/model overrides
    - Renders chip UI with dropdown selectors

### Step 9: Extract StageContent (the big one)

15. **StageContent** (lines 980-1602, ~622 lines) -> `src/components/project/StageContent.tsx`
    - This is the largest extraction. Currently receives 16 props (lines 2132-2151):
      `project, stage, tasks, brief, briefExists, costs, staleness, assessment, pipeline, runner, viewingSession, viewingCliSession, viewingFiles, setViewingSession, setViewingCliSession, setViewingFiles`
    - **Recommended: Create `ProjectDetailContext`** to avoid this prop drilling:
      ```tsx
      // src/components/project/ProjectDetailContext.tsx
      interface ProjectDetailContextValue {
        project: Project
        projectId: string
        pipeline: PipelineState
        runner: PipelineRunner
        viewingSession: string | null
        setViewingSession: (key: string | null) => void
        viewingCliSession: { taskId: string; taskTitle: string } | null
        setViewingCliSession: (v: { taskId: string; taskTitle: string } | null) => void
        viewingFiles: { taskId: string; taskTitle: string } | null
        setViewingFiles: (v: { taskId: string; taskTitle: string } | null) => void
      }
      ```
    - Internal to StageContent:
      - 12+ `useState` hooks for expanded task, editing, confirm dialogs, add-task form
      - 8 `useMutation` calls: `transitionTask`, `deleteTask`, `createTask`, `validateGate`, `directAdvance`, `sendBackStage`, `resetTask`, `claimTask`, `unclaimTask`, `completeManualTask`, `syncManualWork`
      - Raw fetch calls at lines 1123-1133 (`handleRunTask`) and 1136-1146 (`handleStopTask`) — should use `runTask()` / `abortTask()` from `TaskService` after R08
      - Contains 14 `: any` and `as any` violations (lines 982, 995, 1289, 1290, 1291, 1334, 1357, 1370, 1377, 1396, 1407)
      - Task list sorting: `.sort((a: any, b: any) => (a.sort_order ?? 999) - ...)` at lines 995, 1289
    - StageContent should import: `TaskExpandedDetails`, `EngineOverrideChips`, `TaskPlanPreview`, `DeliverablePanel` from sibling files

### Step 10: Extract footer/banner components

16. **ImpactBanner** (lines 1604-1666, ~62 lines) -> `src/components/project/ImpactBanner.tsx`
    - Props: `{ assessment, projectId, staleness }`
    - Has own `useMutation` calls for `decideOnItem`, `updateAssessmentStatus`
    - Renders impact assessment banner with approve/reject buttons

17. **CostsFooter** (lines 1670-1710, ~40 lines) -> `src/components/project/CostsFooter.tsx`
    - Props: `{ projectId }`
    - Has own `useQuery` for `getProjectCosts(projectId)`
    - Internal state: `expanded` (useState)
    - Renders cost summary with expandable department breakdown
    - Contains `costs.byDepartment.map((dept: any, i: number)` at line 1694

### Step 11: Update the main ProjectDetail component

18. Update `src/pages/ProjectDetail.tsx` to:
    - Remove all extracted code (steps 1-10)
    - Add imports for all new files
    - Create `ProjectDetailContext.Provider` wrapper if using context approach
    - The remaining component should be ~300-400 lines: route params, main queries, layout shell, tab navigation, dialog state management
    - Replace raw `project={project as any}` at line 2112 with proper typing after R01
    - Replace `(project as any).github_repo` etc. at lines 2158-2161 with proper typing after R01

### Step 12: Update barrel exports

19. Add new components to `src/components/ui/index.ts`:
    ```ts
    export { ConfirmDialog } from './ConfirmDialog'
    export { InputDialog } from './InputDialog'
    export { NoticeDialog } from './NoticeDialog'
    ```

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/ui/ConfirmDialog.tsx` | Reusable confirm dialog with configurable variant | ~35 |
| `src/components/ui/InputDialog.tsx` | Reusable prompt dialog with text input | ~40 |
| `src/components/ui/NoticeDialog.tsx` | Informational dialog with variant icon | ~30 |
| `src/constants/projectStages.ts` | `PROJECT_STAGES`, `STATUS_CONFIG`, `TASK_STATUS_CONFIG`, `TASK_TRANSITIONS` | ~80 |
| `src/components/project/LastActivityLabel.tsx` | `LastActivityLabel` + `ElapsedTimer` timer components | ~40 |
| `src/components/project/StageBreadcrumb.tsx` | Stage breadcrumb navigation bar | ~60 |
| `src/components/project/BriefVersionCard.tsx` | Single brief version display card | ~125 |
| `src/components/project/BriefStageViewer.tsx` | Brief version list with active version selection | ~70 |
| `src/components/project/TaskPlanPreview.tsx` | Task plan preview with JSON parsing | ~65 |
| `src/components/project/ValidationResults.tsx` | Validation check pass/fail list | ~30 |
| `src/components/project/FileManifest.tsx` | File manifest with action indicators | ~25 |
| `src/components/project/DeliverablePanel.tsx` | Task deliverable viewer with review actions | ~175 |
| `src/components/project/TaskExpandedDetails.tsx` | Task expanded row with edit form + `renderEngineModelOptions` | ~125 |
| `src/components/project/EngineOverrideChips.tsx` | Engine/model override chip selector | ~80 |
| `src/components/project/StageContent.tsx` | Stage task list, gate panel, add-task form, action buttons | ~630 |
| `src/components/project/ProjectDetailContext.tsx` | React context to eliminate 16-prop drilling | ~35 |
| `src/components/project/ImpactBanner.tsx` | Impact assessment banner with actions | ~65 |
| `src/components/project/CostsFooter.tsx` | Project cost summary with expandable breakdown | ~45 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/ProjectDetail.tsx` | Remove ~1900 lines of extracted code; add imports for all new files; add context provider; reduce to ~350 lines |
| `src/components/ui/index.ts` | Add exports for `ConfirmDialog`, `InputDialog`, `NoticeDialog` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Project detail page renders correctly with all stages visible
- [ ] Stage breadcrumb navigation works (click stage -> shows tasks)
- [ ] Task expand/collapse works with edit form
- [ ] Deliverable panel loads with review actions functional
- [ ] Brief viewer loads versions and switches between them
- [ ] Impact banner approve/reject buttons work
- [ ] Cost footer expands to show department breakdown
- [ ] Confirm/Input/Notice dialogs work for task delete, rename, gate actions
- [ ] Pipeline run/stop buttons work (verify raw fetch replaced with TaskService methods)
- [ ] All `useMutation` invalidations still trigger correct query refetches

## Notes
- **R01 must be done first** to add missing fields to `Task` and `Project` types. Without it, the extracted files will still need `as any` casts for `status_reason`, `engine_override`, `model_override`, `started_at`, `last_session_key`, `last_attempt`, `github_repo`, `github_push_enabled`, `github_push_pending`, `slug`.
- **R08 must be done first** to add `runTask()`, `abortTask()`, `getTaskAttempts()` to `TaskService` and `getBriefVersions()` to `ProjectChatService`. Otherwise `StageContent` and `DeliverablePanel` and `BriefStageViewer` will still contain raw fetch calls.
- The `StageContent` component at 622 lines is itself a candidate for further decomposition (task list, gate panel, add-task form). Consider splitting further after the initial extraction if the file remains unwieldy.
- The `ProjectDetailContext` approach is recommended over prop drilling, but either works. If using context, wrap the content area in `ProjectDetail.tsx` with `<ProjectDetailContext.Provider>` and have `StageContent`, `ImpactBanner`, `CostsFooter` consume it.
- Watch for circular imports: `StageContent` imports `TaskExpandedDetails`, `EngineOverrideChips`, `TaskPlanPreview`, `DeliverablePanel` — ensure none of these import back from `StageContent`.
- The `TASK_TRANSITIONS` constant uses lucide icon components as values (e.g., `icon: Play`). The extracted `projectStages.ts` file needs to import these icons.
