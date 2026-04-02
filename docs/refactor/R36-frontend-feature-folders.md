# R36: Frontend Feature-Based Folder Migration

**Phase:** 4
**Effort:** L
**Risk:** High
**Dependencies:** R20-R28 (Phase 3 page splits), R35 (utility consolidation)
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s): The entire `src/` directory -- 95+ files across `pages/` (17 files), `components/` (30+ files across 6 subdirectories + 4 loose files), `hooks/` (6 files), `services/` (19 files), `types/` (2 files), `theme/` (1 file), `lib/` (9 files after R35)
- Violations: Frontend audit Section 7 "Problems":
  - Item 2: "Pages are monoliths" (resolved by Phase 3 splits, but extracted components land in `components/project/` etc.)
  - Item 3: "Loose files in `components/`" (`EditSessionLabelDialog.tsx`, `NewSessionDialog.tsx` are chat-specific)
  - Item 5: "Type-based organization doesn't scale: `pages/` and `components/` are split by type rather than by feature, making it hard to find all code related to a feature."

## What To Do

### Step 1: Create the `src/features/` directory tree

```
mkdir -p src/features/chat
mkdir -p src/features/cli
mkdir -p src/features/dashboard
mkdir -p src/features/devops
mkdir -p src/features/ideas
mkdir -p src/features/project
mkdir -p src/features/analytics
mkdir -p src/features/credits
mkdir -p src/features/memory
mkdir -p src/features/org-chart
mkdir -p src/features/sessions
mkdir -p src/features/tasks
mkdir -p src/features/prompts
mkdir -p src/features/activity
mkdir -p src/features/settings
mkdir -p src/features/status-bar
```

### Step 2: Create `src/app/` directory and move app-level files

1. Create `src/app/` directory.
2. Move `src/App.tsx` to `src/app/App.tsx`.
3. Move `src/main.tsx` to `src/app/main.tsx`.
4. Move `src/index.css` (if it exists) to `src/app/index.css`.
5. Update `index.html` to reference the new `src/app/main.tsx` entry point.
6. Update `src/app/main.tsx` to import from `src/app/App.tsx`.

### Step 3: Migrate `features/chat/`

Move from `src/pages/`:
1. `Chat.tsx` -> `src/features/chat/ChatPage.tsx` (rename)

Move from `src/components/chat/`:
2. `ChatInputBar.tsx` -> `src/features/chat/ChatInputBar.tsx`

Move from `src/components/` (loose chat-specific files):
3. `EditSessionLabelDialog.tsx` -> `src/features/chat/EditSessionLabelDialog.tsx`
4. `NewSessionDialog.tsx` -> `src/features/chat/NewSessionDialog.tsx`

After Phase 3 splits (R20-R22), the following extracted components should also live here:
5. `CopyMessageButton.tsx` -> `src/features/chat/CopyMessageButton.tsx`
6. `ImageBlock.tsx` -> `src/features/chat/ImageBlock.tsx`
7. `MessageBlocks.tsx` -> `src/features/chat/MessageBlocks.tsx`
8. `AssistantMarkdown.tsx` -> `src/features/chat/AssistantMarkdown.tsx`
9. `PinToCanvasMenu.tsx` -> `src/features/chat/PinToCanvasMenu.tsx`
10. `ToolCallBlock.tsx` -> `src/features/chat/ToolCallBlock.tsx`

### Step 4: Migrate `features/cli/`

Move from `src/pages/`:
1. `CliTerminal.tsx` -> `src/features/cli/CliTerminalPage.tsx` (rename)

Move from `src/components/cli/`:
2. `CommandExplorer.tsx` -> `src/features/cli/CommandExplorer.tsx`
3. `TerminalPanel.tsx` -> `src/features/cli/TerminalPanel.tsx`
4. `LogsPanel.tsx` -> `src/features/cli/LogsPanel.tsx`
5. `commandData.ts` -> `src/features/cli/commandData.ts`
6. `types.ts` -> `src/features/cli/types.ts`

### Step 5: Migrate `features/dashboard/`

Move from `src/pages/`:
1. `Dashboard.tsx` -> `src/features/dashboard/DashboardPage.tsx` (rename)

After Phase 3 splits (R25), the following extracted components should also live here:
2. `CEODashboard.tsx` -> `src/features/dashboard/CEODashboard.tsx`
3. `SystemDashboard.tsx` -> `src/features/dashboard/SystemDashboard.tsx`
4. `StatCard.tsx` -> `src/features/dashboard/StatCard.tsx`

### Step 6: Migrate `features/devops/`

Move from `src/pages/`:
1. `DevOps.tsx` -> `src/features/devops/DevOpsPage.tsx` (rename)

After R08/R26, the following should also live here:
2. `DevOpsService.ts` -> `src/features/devops/DevOpsService.ts`

### Step 7: Migrate `features/ideas/`

Move from `src/pages/`:
1. `IdeasLab.tsx` -> `src/features/ideas/IdeasLabPage.tsx` (rename)

Move from `src/components/ideas/`:
2. `IdeasList.tsx` -> `src/features/ideas/IdeasList.tsx`
3. `CanvasPanel.tsx` -> `src/features/ideas/CanvasPanel.tsx`

### Step 8: Migrate `features/project/`

Move from `src/pages/`:
1. `ProjectDetail.tsx` -> `src/features/project/ProjectDetailPage.tsx` (rename)
2. `ProjectChat.tsx` -> `src/features/project/ProjectChatPage.tsx` (rename)
3. `Projects.tsx` -> `src/features/project/ProjectsPage.tsx` (rename)

Move from `src/components/project/` (all 11 files):
4. `StageSettingsDialog.tsx` -> `src/features/project/StageSettingsDialog.tsx`
5. `ProjectChatCanvas.tsx` -> `src/features/project/ProjectChatCanvas.tsx`
6. `CliSessionDialog.tsx` -> `src/features/project/CliSessionDialog.tsx`
7. `ProjectReport.tsx` -> `src/features/project/ProjectReport.tsx`
8. `ApplyReviewDialog.tsx` -> `src/features/project/ApplyReviewDialog.tsx`
9. `FileExplorerDialog.tsx` -> `src/features/project/FileExplorerDialog.tsx`
10. `GitHubSection.tsx` -> `src/features/project/GitHubSection.tsx`
11. `ImportProjectModal.tsx` -> `src/features/project/ImportProjectModal.tsx`
12. `PipelineLogDialog.tsx` -> `src/features/project/PipelineLogDialog.tsx`
13. `ProjectInfoTab.tsx` -> `src/features/project/ProjectInfoTab.tsx`
14. `SessionViewerDialog.tsx` -> `src/features/project/SessionViewerDialog.tsx`

After Phase 3 splits (R20), the following extracted components should also live here:
15. `StageContent.tsx` -> `src/features/project/StageContent.tsx`
16. `DeliverablePanel.tsx` -> `src/features/project/DeliverablePanel.tsx`
17. `BriefVersionCard.tsx` -> `src/features/project/BriefVersionCard.tsx`
18. `BriefStageViewer.tsx` -> `src/features/project/BriefStageViewer.tsx`
19. `StageBreadcrumb.tsx` -> `src/features/project/StageBreadcrumb.tsx`
20. `TaskExpandedDetails.tsx` -> `src/features/project/TaskExpandedDetails.tsx`
21. `EngineOverrideChips.tsx` -> `src/features/project/EngineOverrideChips.tsx`
22. `ImpactBanner.tsx` -> `src/features/project/ImpactBanner.tsx`
23. `CostsFooter.tsx` -> `src/features/project/CostsFooter.tsx`
24. `TaskPlanPreview.tsx` -> `src/features/project/TaskPlanPreview.tsx`
25. `statusConfig.ts` -> `src/features/project/statusConfig.ts`

### Step 9: Migrate remaining feature folders

**`features/analytics/`:**
- `Analytics.tsx` -> `src/features/analytics/AnalyticsPage.tsx`

**`features/credits/`:**
- `Credits.tsx` -> `src/features/credits/CreditsPage.tsx`
- After R08: `CreditsService.ts` -> `src/features/credits/CreditsService.ts`

**`features/memory/`:**
- `Memory.tsx` -> `src/features/memory/MemoryPage.tsx`

**`features/org-chart/`:**
- `OrgChart.tsx` -> `src/features/org-chart/OrgChartPage.tsx`
- After R27: `DepartmentCard.tsx`, `LeaderCard.tsx`, `ConfigModal.tsx`, `departmentConfig.ts`

**`features/sessions/`:**
- `Sessions.tsx` -> `src/features/sessions/SessionsPage.tsx`

**`features/tasks/`:**
- `Tasks.tsx` -> `src/features/tasks/TasksPage.tsx`

**`features/prompts/`:**
- `Prompts.tsx` -> `src/features/prompts/PromptsPage.tsx`

**`features/activity/`:**
- `Activity.tsx` -> `src/features/activity/ActivityPage.tsx`

**`features/settings/`:**
- `Settings.tsx` -> `src/features/settings/SettingsPage.tsx`

**`features/status-bar/`:**
Move all files from `src/components/StatusBar/`:
- `StatusBar.tsx` -> `src/features/status-bar/StatusBar.tsx`
- `StatusBarCards.tsx` -> `src/features/status-bar/StatusBarCards.tsx`
- `StatusChip.tsx` -> `src/features/status-bar/StatusChip.tsx`
- `MiniProviderCard.tsx` -> `src/features/status-bar/MiniProviderCard.tsx`
- `useStatusData.ts` -> `src/features/status-bar/useStatusData.ts`
- `utils.ts` -> `src/features/status-bar/utils.ts`
- `index.ts` -> `src/features/status-bar/index.ts`

### Step 10: Keep shared directories in place

The following directories stay at `src/` level as shared code:

```
src/components/ui/     -- Badge, Button, Card, Input, Modal, Skeleton, Tabs, + new shared components
src/components/layout/ -- PageContainer, Sidebar, MobileAppBar
src/components/        -- ErrorBoundary.tsx, UsagePill.tsx
src/hooks/             -- Shared cross-feature hooks (useAutoScroll, useChatDraft, etc.)
src/services/          -- Shared services (ChatService, GatewayService, ProjectService, etc.)
src/lib/               -- Utilities (after R35)
src/theme/             -- tokens.ts
src/types/             -- Shared type definitions
```

### Step 11: Update `src/pages/index.ts` barrel export

Replace the barrel export file `src/pages/index.ts` (13 lines) with a new barrel that re-exports from feature folders, OR update `App.tsx` route definitions to import directly from feature folders:

```ts
// In App.tsx (or router config), change:
import { Chat } from '@/pages/Chat'
// To:
import { ChatPage } from '@/features/chat/ChatPage'
```

### Step 12: Update all imports across the codebase

This is the largest part of the refactor. Every cross-file import must be updated. Use IDE refactoring tools or `find-and-replace` with these patterns:

| Old Import Path | New Import Path |
|----------------|-----------------|
| `@/pages/Chat` | `@/features/chat/ChatPage` |
| `@/pages/Dashboard` | `@/features/dashboard/DashboardPage` |
| `@/pages/ProjectDetail` | `@/features/project/ProjectDetailPage` |
| `@/pages/ProjectChat` | `@/features/project/ProjectChatPage` |
| `@/pages/Projects` | `@/features/project/ProjectsPage` |
| `@/pages/IdeasLab` | `@/features/ideas/IdeasLabPage` |
| `@/pages/DevOps` | `@/features/devops/DevOpsPage` |
| `@/pages/OrgChart` | `@/features/org-chart/OrgChartPage` |
| `@/pages/CliTerminal` | `@/features/cli/CliTerminalPage` |
| `@/pages/Analytics` | `@/features/analytics/AnalyticsPage` |
| `@/pages/Credits` | `@/features/credits/CreditsPage` |
| `@/pages/Memory` | `@/features/memory/MemoryPage` |
| `@/pages/Sessions` | `@/features/sessions/SessionsPage` |
| `@/pages/Tasks` | `@/features/tasks/TasksPage` |
| `@/pages/Prompts` | `@/features/prompts/PromptsPage` |
| `@/pages/Activity` | `@/features/activity/ActivityPage` |
| `@/pages/Settings` | `@/features/settings/SettingsPage` |
| `@/components/chat/*` | `@/features/chat/*` |
| `@/components/cli/*` | `@/features/cli/*` |
| `@/components/ideas/*` | `@/features/ideas/*` |
| `@/components/project/*` | `@/features/project/*` |
| `@/components/StatusBar/*` | `@/features/status-bar/*` |
| `@/components/EditSessionLabelDialog` | `@/features/chat/EditSessionLabelDialog` |
| `@/components/NewSessionDialog` | `@/features/chat/NewSessionDialog` |

### Step 13: Delete empty source directories

1. Delete `src/pages/` (all files moved to `src/features/`)
2. Delete `src/components/chat/` (moved to `src/features/chat/`)
3. Delete `src/components/cli/` (moved to `src/features/cli/`)
4. Delete `src/components/ideas/` (moved to `src/features/ideas/`)
5. Delete `src/components/project/` (moved to `src/features/project/`)
6. Delete `src/components/StatusBar/` (moved to `src/features/status-bar/`)
7. Remove loose files from `src/components/` that were moved (EditSessionLabelDialog, NewSessionDialog)

Remaining in `src/components/`: `ui/`, `layout/`, `ErrorBoundary.tsx`, `UsagePill.tsx`.

## Target Structure

From audit Section 7 "Proposed Structure":

```
src/
├── app/
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
│
├── components/
│   ├── ui/                          # Design system primitives
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   ├── ConfirmDialog.tsx         # NEW (from R09)
│   │   ├── EmptyState.tsx            # NEW (from R09)
│   │   ├── FormDialog.tsx            # NEW (from R09)
│   │   ├── Input.tsx
│   │   ├── Modal.tsx
│   │   ├── Skeleton.tsx
│   │   ├── StatusBadge.tsx           # NEW (from R09)
│   │   ├── Tabs.tsx
│   │   ├── Toggle.tsx               # NEW (from R09)
│   │   └── index.ts
│   ├── layout/
│   │   ├── PageContainer.tsx
│   │   ├── Sidebar.tsx
│   │   └── MobileAppBar.tsx
│   ├── ErrorBoundary.tsx
│   └── UsagePill.tsx
│
├── features/
│   ├── chat/
│   │   ├── ChatPage.tsx
│   │   ├── AssistantMarkdown.tsx
│   │   ├── ChatInputBar.tsx
│   │   ├── CopyMessageButton.tsx
│   │   ├── EditSessionLabelDialog.tsx
│   │   ├── ImageBlock.tsx
│   │   ├── MessageBlocks.tsx
│   │   ├── NewSessionDialog.tsx
│   │   ├── PinToCanvasMenu.tsx
│   │   └── ToolCallBlock.tsx
│   ├── cli/
│   │   ├── CliTerminalPage.tsx
│   │   ├── CommandExplorer.tsx
│   │   ├── TerminalPanel.tsx
│   │   ├── LogsPanel.tsx
│   │   ├── commandData.ts
│   │   └── types.ts
│   ├── dashboard/
│   │   ├── DashboardPage.tsx
│   │   ├── CEODashboard.tsx
│   │   ├── SystemDashboard.tsx
│   │   └── StatCard.tsx
│   ├── devops/
│   │   ├── DevOpsPage.tsx
│   │   └── DevOpsService.ts
│   ├── ideas/
│   │   ├── IdeasLabPage.tsx
│   │   ├── IdeasList.tsx
│   │   └── CanvasPanel.tsx
│   ├── project/
│   │   ├── ProjectsPage.tsx
│   │   ├── ProjectDetailPage.tsx
│   │   ├── ProjectChatPage.tsx
│   │   ├── StageContent.tsx
│   │   ├── DeliverablePanel.tsx
│   │   ├── BriefVersionCard.tsx
│   │   ├── BriefStageViewer.tsx
│   │   ├── StageBreadcrumb.tsx
│   │   ├── TaskExpandedDetails.tsx
│   │   ├── EngineOverrideChips.tsx
│   │   ├── ImpactBanner.tsx
│   │   ├── CostsFooter.tsx
│   │   ├── TaskPlanPreview.tsx
│   │   ├── ApplyReviewDialog.tsx
│   │   ├── CliSessionDialog.tsx
│   │   ├── FileExplorerDialog.tsx
│   │   ├── GitHubSection.tsx
│   │   ├── ImportProjectModal.tsx
│   │   ├── PipelineLogDialog.tsx
│   │   ├── ProjectChatCanvas.tsx
│   │   ├── ProjectInfoTab.tsx
│   │   ├── ProjectReport.tsx
│   │   ├── SessionViewerDialog.tsx
│   │   ├── StageSettingsDialog.tsx
│   │   └── statusConfig.ts
│   ├── analytics/
│   │   └── AnalyticsPage.tsx
│   ├── credits/
│   │   ├── CreditsPage.tsx
│   │   └── CreditsService.ts
│   ├── memory/
│   │   └── MemoryPage.tsx
│   ├── org-chart/
│   │   ├── OrgChartPage.tsx
│   │   ├── DepartmentCard.tsx
│   │   ├── LeaderCard.tsx
│   │   ├── ConfigModal.tsx
│   │   └── departmentConfig.ts
│   ├── sessions/
│   │   └── SessionsPage.tsx
│   ├── tasks/
│   │   └── TasksPage.tsx
│   ├── prompts/
│   │   └── PromptsPage.tsx
│   ├── activity/
│   │   └── ActivityPage.tsx
│   ├── settings/
│   │   └── SettingsPage.tsx
│   └── status-bar/
│       ├── StatusBar.tsx
│       ├── StatusBarCards.tsx
│       ├── StatusChip.tsx
│       ├── MiniProviderCard.tsx
│       ├── useStatusData.ts
│       └── utils.ts
│
├── hooks/                            # Shared cross-feature hooks
│   ├── useAutoScroll.ts
│   ├── useChatDraft.ts
│   ├── useConfirmDialog.ts
│   ├── useCreditsStatus.ts
│   ├── useGatewayStatus.ts
│   ├── useMediaQuery.ts
│   ├── usePipelineRunner.ts
│   ├── useVoiceInput.ts
│   └── useVoiceTTS.ts
│
├── services/
│   ├── index.ts
│   ├── apiClient.ts
│   ├── AgentService.ts
│   ├── AppStateService.ts
│   ├── ChatService.ts
│   ├── CronService.ts
│   ├── DepartmentService.ts
│   ├── GatewayService.ts
│   ├── IdeasService.ts
│   ├── ImpactService.ts
│   ├── LogService.ts
│   ├── MemoryService.ts
│   ├── ModelService.ts
│   ├── OrchestratorService.ts
│   ├── PairingService.ts
│   ├── ProjectChatService.ts
│   ├── ProjectService.ts
│   ├── PromptsService.ts
│   ├── SessionService.ts
│   └── TaskService.ts
│
├── lib/
│   ├── utils.ts
│   ├── format.ts
│   ├── markdown.ts
│   ├── format-time/
│   │   ├── format-datetime.ts
│   │   ├── format-duration.ts
│   │   └── format-relative.ts
│   └── text/
│       ├── assistant-visible-text.ts
│       ├── code-regions.ts
│       └── reasoning-tags.ts
│
├── theme/
│   └── tokens.ts
│
└── types/
    ├── index.ts
    └── credits.ts
```

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/app/App.tsx` | Moved from `src/App.tsx` | 79 |
| `src/app/main.tsx` | Moved from `src/main.tsx` | 35 |

All other files are moves, not new creations. ~70 files are relocated into `src/features/` subdirectories.

## Files Modified
| File | Change |
|------|--------|
| `index.html` | Update entry point path to `src/app/main.tsx` |
| `src/app/main.tsx` | Update import of `App` component |
| `src/app/App.tsx` | Update all page imports to `@/features/*/` paths |
| Every file that imports from `@/pages/*` | Update to `@/features/*/` |
| Every file that imports from `@/components/chat/*` | Update to `@/features/chat/*` |
| Every file that imports from `@/components/cli/*` | Update to `@/features/cli/*` |
| Every file that imports from `@/components/ideas/*` | Update to `@/features/ideas/*` |
| Every file that imports from `@/components/project/*` | Update to `@/features/project/*` |
| Every file that imports from `@/components/StatusBar/*` | Update to `@/features/status-bar/*` |
| Every file that imports `EditSessionLabelDialog` or `NewSessionDialog` from `@/components/` | Update to `@/features/chat/` |
| `tsconfig.json` or `vite.config.ts` | Add `@/features/*` path alias if not covered by existing `@/*` wildcard |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -r '@/pages/' src/` returns zero results
- [ ] `grep -r '@/components/chat/' src/` returns zero results
- [ ] `grep -r '@/components/cli/' src/` returns zero results
- [ ] `grep -r '@/components/ideas/' src/` returns zero results
- [ ] `grep -r '@/components/project/' src/` returns zero results
- [ ] `grep -r '@/components/StatusBar/' src/` returns zero results
- [ ] All routes render correctly in the browser
- [ ] `src/pages/` directory no longer exists
- [ ] `src/components/` only contains `ui/`, `layout/`, `ErrorBoundary.tsx`, `UsagePill.tsx`
- [ ] Vite dev server hot-reload works
- [ ] No broken lazy-loaded routes

## Notes
- This is the highest-risk refactor in the entire series because it touches nearly every file in the codebase. Do it last, after all other refactors are complete and stable.
- Consider doing this in sub-PRs: one feature folder at a time (e.g., first migrate `cli/`, then `dashboard/`, etc.) to keep diffs reviewable.
- The `@/*` path alias in `tsconfig.json` / `vite.config.ts` likely maps to `src/*`, so `@/features/chat/ChatPage` will resolve to `src/features/chat/ChatPage.tsx` without additional config.
- Some page files are renamed (e.g., `Chat.tsx` -> `ChatPage.tsx`). This helps distinguish page-level components from sub-components within the same feature folder.
- Feature-specific services like `DevOpsService.ts` and `CreditsService.ts` are co-located with their features. Shared services (used by multiple features) stay in `src/services/`.
- The `status-bar` feature folder uses a hyphenated name to match the `StatusBar` component's current directory naming convention.
- If using git, prefer `git mv` for each file move to preserve file history.
