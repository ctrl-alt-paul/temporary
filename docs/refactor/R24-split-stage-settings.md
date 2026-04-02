# R24: Split StageSettingsDialog.tsx

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R02, R09
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/components/project/StageSettingsDialog.tsx` (750 lines)
- Violations: 643-line main component with 9 `useState` hooks, 6 `useQuery` hooks, and 6 `useMutation` hooks; 3 helper functions defined outside component (lines 52-87); inline `GitHubSettingsPanel` sub-component (lines 90-106); raw `fetch` for chat model GET/PUT (lines 159, 214-218); `as any` cast at line 96 (`data?.project as any`); `catch (e: any)` at line 713; 4-tab panel structure with each tab rendering 70-100 lines of JSX inline

## What To Do

### Step 1: Extract helper functions

1. **renderModelOptions** (lines 52-69, ~18 lines) -> `src/utils/modelOptions.tsx`
   - Function signature: `function renderModelOptions(models: EngineModel[]): React.ReactNode`
   - Renders `<option>` and `<optgroup>` elements for engine model dropdowns
   - Handles grouped models (`model.group`) vs flat models
   - Import type `EngineModel` from `@/services/ProjectService`
   - This utility is also used by `renderEngineModelOptions` in `ProjectDetail.tsx` (line 877) — unify both into this shared file

2. **getModelsForEngine** (lines 72-81, ~10 lines) -> co-locate in `src/utils/modelOptions.tsx`
   - Function signature: `function getModelsForEngine(engine: BuildEngine, engineModels: EngineModelsMap, gatewayModels: EngineModel[]): EngineModel[]`
   - Returns the appropriate model list for a given engine
   - Import types `BuildEngine`, `EngineModelsMap`, `EngineModel` from `@/services/ProjectService`

3. **resolveAutoHint** (lines 84-87, ~4 lines) -> co-locate in `src/utils/modelOptions.tsx`
   - Function signature: `function resolveAutoHint(engine: BuildEngine, stage: string): string`
   - Returns a human-readable hint string for auto-resolved engine/model

### Step 2: Extract tab panel components

4. **EngineModelTab** (lines 336-508, ~172 lines) -> `src/components/project/settings/EngineModelTab.tsx`
   - Props: `{ projectId, localSettings, setLocalSettings, buildEngine, setBuildEngine, defaultModel, setDefaultModel, chatModel, setChatModel, execSettings, saved, setSaved }`
   - Absorbs `engineMutation` (lines 194-202), `modelMutation` (lines 204-210), `chatModelMutation` (lines 212-225)
   - Absorbs `engineQuery` (lines 137-141), `gatewayModelsQuery` (lines 147-150), `engineModelsQuery` (lines 151-154), `chatModelQuery` (lines 156-164)
   - Renders: project default engine selector, chat model selector, per-stage engine + model overrides grid
   - Has both mobile (stacked) and desktop (grid) layouts
   - Import `renderModelOptions`, `getModelsForEngine`, `resolveAutoHint` from `@/utils/modelOptions`

5. **ApprovalsTab** (lines 511-598, ~87 lines) -> `src/components/project/settings/ApprovalsTab.tsx`
   - Props: `{ localSettings, setLocalSettings, qaBugRouting, setQaBugRouting, wireframeMode, setWireframeMode, qaRoutingMutation, saved, setSaved }`
   - Renders: approval mode toggles (manual/auto per stage), bulk approval buttons, QA bug routing selector, wireframe mode selector
   - Absorbs `qaRoutingMutation` (lines 190-193) — or receive as prop from parent

6. **ExecutionTab** (lines 601-687, ~86 lines) -> `src/components/project/settings/ExecutionTab.tsx`
   - Props: `{ execSettings, setExecSettings, execMutation, saved, setSaved }`
   - Renders: task timeout input, auto-retry toggle and count, save button
   - Absorbs `execMutation` (lines 233-240) — or receive as prop from parent

7. **GitHubDocsTab** (lines 690-719, ~29 lines) -> `src/components/project/settings/GitHubDocsTab.tsx`
   - Props: `{ projectId }`
   - Renders: `GitHubSettingsPanel` sub-component + documentation section with README update task creation
   - Absorbs `GitHubSettingsPanel` (lines 90-106) as a private sub-component within the same file
   - Contains the `createTask` call for README generation (line 707-713)
   - Contains `catch (e: any)` at line 713 — replace with `catch (e: unknown)`

### Step 3: Extract raw fetch to service layer

8. **Chat model API** (lines 159, 214-218) -> Add to `ProjectChatService.ts`
   - Add `getChatModel(projectId: string): Promise<{ chat_model: string | null; default_model: string | null }>`
   - Add `setChatModel(projectId: string, model: string | null): Promise<void>`
   - Replace raw `fetch('/api/project-chat/${projectId}/chat-model')` GET at line 159
   - Replace raw `fetch('/api/project-chat/${projectId}/chat-model', { method: 'PUT', ... })` at lines 214-218
   - After R02: use shared `fetchJson` helper

### Step 4: Clean up type violations

9. Replace `data?.project as any` at line 96 (in `GitHubSettingsPanel`) with proper `Project` type from `@/services/ProjectService` (after R01)
10. Replace `catch (e: any)` at line 713 with `catch (e: unknown)` and use `e instanceof Error ? e.message : 'Unknown error'`

### Step 5: Simplify the main component

11. After all extractions, `StageSettingsDialog.tsx` should contain:
    - Imports for all extracted tab components
    - The `TABS` constant (lines 42-47)
    - The main `StageSettingsDialog` component with:
      - Props: `{ open, onClose, projectId }`
      - State: `activeTab`, `localSettings`, `qaBugRouting`, `wireframeMode`, `buildEngine`, `defaultModel`, `chatModel`, `execSettings`, `saved`
      - `settingsQuery` (lines 127-131) and `useEffect` for hydrating local state from query data
      - `saveMutation` (lines 226-232) for saving stage settings
      - Tab bar rendering with `AnimatePresence` animation
      - Conditional rendering of extracted tab components based on `activeTab`
    - Estimated ~200-250 lines after extraction

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/utils/modelOptions.tsx` | `renderModelOptions`, `getModelsForEngine`, `resolveAutoHint` — shared engine/model dropdown helpers | ~35 |
| `src/components/project/settings/EngineModelTab.tsx` | Engine & Model tab panel with queries and mutations | ~180 |
| `src/components/project/settings/ApprovalsTab.tsx` | Approvals tab panel with QA routing and wireframe mode | ~95 |
| `src/components/project/settings/ExecutionTab.tsx` | Execution tab panel with timeout and retry settings | ~95 |
| `src/components/project/settings/GitHubDocsTab.tsx` | GitHub & Docs tab panel with GitHubSettingsPanel | ~45 |

## Files Modified
| File | Change |
|------|--------|
| `src/components/project/StageSettingsDialog.tsx` | Remove ~500 lines of extracted code; add imports for tab components and helpers; reduce to ~250 lines |
| `src/services/ProjectChatService.ts` | Add `getChatModel()` and `setChatModel()` methods |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Stage settings dialog opens from project detail page
- [ ] Engine & Model tab: change project default engine, verify per-stage overrides save
- [ ] Engine & Model tab: change chat model, verify it persists after close/reopen
- [ ] Approvals tab: toggle approval modes, verify QA bug routing saves
- [ ] Execution tab: change timeout and retry settings, verify they save
- [ ] GitHub & Docs tab: GitHub section renders with correct project data
- [ ] GitHub & Docs tab: README update task creation works
- [ ] Save button shows success feedback (green check animation)
- [ ] Tab switching animation works (framer-motion `AnimatePresence`)
- [ ] Dialog close and reopen preserves last-saved settings

## Notes
- **R02 (apiClient)** should be done first to provide the shared `fetchJson` helper. Without it, the extracted tab components will need their own fetch abstractions for the chat model API.
- **R09 (FormDialog)** is a soft dependency — the dialog shell pattern could benefit from `FormDialog` but is not required since `StageSettingsDialog` uses `Modal` directly.
- The `TABS` constant at lines 42-47 defines 4 tabs with keys `'engine'`, `'approvals'`, `'execution'`, `'github'` — each with an icon and label. Keep this in the parent component as it drives tab rendering.
- The `EngineModelTab` is the most complex extraction (172 lines of JSX + 4 queries + 3 mutations). Consider whether the queries and mutations should live in the tab or be passed as props. Recommendation: keep them in the tab component for colocation, as they are only used by that tab.
- The `renderModelOptions` helper at lines 52-69 is functionally identical to `renderEngineModelOptions` in `ProjectDetail.tsx` (lines 877-894). Extracting to `src/utils/modelOptions.tsx` enables both files to share it.
- The `GitHubSettingsPanel` sub-component (lines 90-106) has its own `useQuery` for project data with `as any` cast at line 96. After R01, this should use the proper `Project` type.
