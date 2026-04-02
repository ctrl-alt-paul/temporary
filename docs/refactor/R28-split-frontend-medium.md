# R28: Split Medium Frontend Files (400-580 lines)

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R01, R02, R03, R04, R05, R09, R14, R17
**Blocked by:** None
**Unblocks:** R36

## Current State

8 files in the :yellow_circle: range (400-580 lines) each need targeted extractions to get under 400 lines:

| File | Lines | Target |
|------|-------|--------|
| `src/services/GatewayService.ts` | 501 | ~380 |
| `src/services/ProjectService.ts` | 497 | ~310 |
| `src/hooks/usePipelineRunner.ts` | 489 | ~300 |
| `src/services/ProjectChatService.ts` | 468 | ~290 |
| `src/components/project/CliSessionDialog.tsx` | 455 | ~380 |
| `src/pages/Memory.tsx` | 448 | ~220 |
| `src/components/project/ProjectReport.tsx` | 440 | ~250 |
| `src/components/ideas/CanvasPanel.tsx` | 425 | ~175 |

---

## File 1: GatewayService.ts (501 lines -> ~380)

### Violations
- 5 utility functions defined before the class (lines 9-80); `as any` casts at lines 479 and 486; 403-line `GatewayClient` class with 142-line `connect()` method

### Step 1: Extract utility functions

1. **Gateway utilities** (lines 9-80, ~72 lines) -> `src/lib/gatewayUtils.ts`
   - `generateId()` (lines 9-17) — UUID generation with `crypto.randomUUID` polyfill
   - `getGatewayConfig()` (lines 21-31) — reads gateway URL from app state service
   - `ensureWebSocketUrl(url: string)` (lines 37-48) — converts HTTP URL to WebSocket URL
   - `isGatewayLocal()` (lines 56-69) — checks if gateway is on localhost
   - `getProxyWsUrl()` (lines 75-80) — constructs proxy WebSocket URL
   - Export all as named exports

### Step 2: Extract type definitions

2. **Gateway types** (lines 83-113) -> `src/types/gateway.ts`
   - `interface ConnectOptions { url?: string }` (lines 83-86)
   - `interface PendingRequest { resolve; reject; timer }` (lines 88-91)
   - Any other internal types used by `GatewayClient`
   - Export as named exports

### Step 3: Clean up type violations

3. Replace `(error as any).code = message.error?.code` at line 479 with a typed error class:
   ```ts
   class GatewayError extends Error { code?: string }
   const err = new GatewayError(message.error?.message); err.code = message.error?.code;
   ```
4. Replace `handler(message as any)` at line 486 with proper typing for terminal message events

### Result
- `GatewayService.ts` reduces from 501 to ~380 lines (class body only + imports)
- New files: `src/lib/gatewayUtils.ts` (~75 lines), `src/types/gateway.ts` (~15 lines)

---

## File 2: ProjectService.ts (497 lines -> ~310)

### Violations
- 7th copy of `fetchJson` helper (line 7); ~180 lines of type/interface definitions inline; large file covering 5+ API domains (dashboard, pipeline, files, settings, analytics, import)

### Step 1: Extract types

5. **ProjectService types** (lines 19-394, ~180 lines of type definitions interspersed with functions) -> `src/types/project.ts`
   - `interface DashboardStats` (lines 21-28)
   - `interface PendingApproval` (lines 30-44)
   - `interface ActivityItem` (lines 46-57)
   - `interface StageDefinition` (lines 59-63)
   - `interface PipelineProject` (lines 67-77)
   - `interface ProjectDetail` (lines 79-104)
   - `interface FileTreeNode` (lines 148-155)
   - `interface FileContent` (lines 157-162)
   - `interface StageSetting` (lines 176-183)
   - `type StageSettingsMap` and related settings types
   - `interface ExecutionSettings` (lines 286-291)
   - `interface AnalyticsSummary` (lines 308-321)
   - `type BuildEngine`, `interface BuildEngineConfig`, `type EngineModelsMap`, `interface EngineModel`
   - Export all as named exports
   - Re-export from `ProjectService.ts` for backward compatibility: `export type { ... } from '@/types/project'`

### Step 2: Replace fetchJson with shared helper

6. Delete `fetchJson` at lines 7-17 -> Import from `@/services/apiClient` (after R02)
   - This is one of 7 identical copies addressed by R02

### Step 3: Fix type violations

7. Replace `Promise<{ task: any }>` at lines 486, 490 (`claimTask`, `unclaimTask` return types) with `Promise<{ task: Task }>` (after R01)

### Result
- `ProjectService.ts` reduces from 497 to ~310 lines (API functions only)
- New file: `src/types/project.ts` (~185 lines)

---

## File 3: usePipelineRunner.ts (489 lines -> ~300)

### Violations
- Own `fetchJson` helper (lines 14-21); own `formatTime`/`formatTimeFromIso` (lines 39-47) — duplicates of `@/services/dateTimeFormat`; 53-line `formatRawLogEntry` switch statement (lines 52-104); 383-line hook with 185-line `connectSse` method; `PipelineState` interface inline (lines 23-35)

### Step 1: Extract log formatting

8. **formatRawLogEntry** (lines 52-104, ~53 lines) -> `src/lib/logFormatting.ts`
   - Function signature: `function formatRawLogEntry(raw: string): { time: string; event: string; message: string; level: string }`
   - Large switch/case that parses raw SSE log lines into structured log entries
   - Handles event types: `stage:start`, `stage:end`, `task:*`, `gate:*`, `pipeline:*`, `error`
   - Export as named export

### Step 2: Remove duplicate date formatters

9. Delete `formatTime` (lines 39-41) and `formatTimeFromIso` (lines 43-47) -> Import from `@/services/dateTimeFormat` or `@/infra/format-time`
   - `formatTime` duplicates `formatTime` from `@/services/dateTimeFormat`
   - `formatTimeFromIso` is a thin wrapper — replace with `formatDateTime` from `@/services/dateTimeFormat`
   - This is addressed by R17 (datetime consolidation)

### Step 3: Extract type definitions

10. **PipelineState** (lines 23-35, ~13 lines) -> `src/types/pipeline.ts`
    - Interface with fields: `isRunning`, `currentStage`, `currentTask`, `log`, `runId`, `error`, `startedAt`, `pipelineRunId`, `completedStages`, `resumeFromStage`
    - Export as named export

### Step 4: Extract SSE event handler map

11. **SSE event listeners** (lines 143-304, ~162 lines within `connectSse`) -> `src/lib/pipelineEventHandlers.ts`
    - Extract the event handler logic into a handler map:
      ```ts
      export type PipelineEventHandlers = {
        onLog: (entry: LogEntry) => void
        onStageStart: (stage: string) => void
        onStageEnd: (stage: string) => void
        onTaskUpdate: (task: string, status: string) => void
        onComplete: () => void
        onError: (error: string) => void
      }
      export function createSseEventSource(url: string, handlers: PipelineEventHandlers): EventSource
      ```
    - The `connectSse` method (lines 127-311) constructs an `EventSource` and wires up `onmessage` with a large switch/case. Extract the switch/case parsing into the handler factory.
    - `connectSse` itself stays in the hook but shrinks to ~40 lines (create EventSource, wire handlers, set cleanup)

### Step 5: Extract hydration logic

12. **Hydration useEffect** (lines 315-373, ~59 lines) -> `src/hooks/usePipelineHydration.ts`
    - Fetches current pipeline state on mount and reconnects SSE if a run is active
    - Function signature:
      ```ts
      export function usePipelineHydration(projectId: string, setState: SetState<PipelineState>, connectSse: (runId: string) => void)
      ```
    - Calls `fetchJson('/api/pipeline/projects/${projectId}/current')` and `fetchJson('/api/pipeline/projects/${projectId}/runs/${runId}/log')`
    - After R02: use shared `fetchJson` from `@/services/apiClient`

### Step 6: Replace fetchJson with shared helper

13. Delete `fetchJson` at lines 14-21 -> Import from `@/services/apiClient` (after R02)

### Result
- `usePipelineRunner.ts` reduces from 489 to ~300 lines
- New files: `src/lib/logFormatting.ts` (~55 lines), `src/types/pipeline.ts` (~15 lines), `src/lib/pipelineEventHandlers.ts` (~100 lines), `src/hooks/usePipelineHydration.ts` (~65 lines)

---

## File 4: ProjectChatService.ts (468 lines -> ~290)

### Violations
- 7th copy of `fetchJson` helper (line 8); ~139 lines of type/interface/constant definitions inline (lines 22-160)

### Step 1: Extract types and constants

14. **ProjectChat types** (lines 22-160, ~139 lines) -> `src/types/projectChat.ts`
    - `type ProjectChatSection` (lines 22-24)
    - `const CANVAS_SECTIONS` (lines 26-29)
    - `const SECTION_LABELS` (lines 31-38)
    - `const ACTIONABLE_SECTIONS` (lines 41-43)
    - `interface ProjectChatSession` (lines 45-55)
    - `interface CliOperation` (lines 61-72)
    - Stream event types: `ContentBlockDelta`, `MessageStart`, `MessageStop`, `StreamEvent` (lines 75-89)
    - `interface ProjectChatMessage` (lines 91-99)
    - `interface ProjectCanvasItem` (lines 101-111)
    - `interface ProjectCanvasState` (lines 113-118)
    - `interface ApplyResult` (lines 132-141)
    - `interface BriefVersion` (lines 143-153)
    - `interface AnalysisResult` (lines 155-160)
    - Export all as named exports
    - Re-export from `ProjectChatService.ts` for backward compatibility: `export type { ... } from '@/types/projectChat'`

### Step 2: Replace fetchJson with shared helper

15. Delete `fetchJson` at lines 8-18 -> Import from `@/services/apiClient` (after R02)

### Result
- `ProjectChatService.ts` reduces from 468 to ~290 lines (API functions only)
- New file: `src/types/projectChat.ts` (~145 lines)

---

## File 5: CliSessionDialog.tsx (455 lines -> ~380)

### Violations
- 3 inline type definitions (`CliEvent` lines 15-36, `AttemptInfo` lines 38-45, `DisplayItem` lines 87-96); `ToolBlock` inline component (lines 49-83) — duplicate of `ToolCallBlock` in Chat.tsx and SessionViewerDialog.tsx; full-screen modal built from scratch (lines 347-452) instead of using `Modal`; auto-scroll pattern duplicated from SessionViewerDialog.tsx (lines 152-162); markdown class string duplicated (line 196)

### Step 1: Replace duplicate ToolBlock with shared component

16. **ToolBlock** (lines 49-83, ~35 lines) -> Delete and use `ToolCallBlock` from `@/components/chat/ToolCallBlock` (after R04)
    - R04 extracts the shared expandable tool-call display component
    - Replace `<ToolBlock>` usage with `<ToolCallBlock>` — verify prop interface matches

### Step 2: Extract type definitions

17. **CLI types** (lines 15-96) -> `src/types/cli.ts`
    - `interface CliEvent { type; subtype?; message?; ... }` (lines 15-36, ~22 lines)
    - `interface AttemptInfo { attempt; status; cost_usd; ... }` (lines 38-45, ~8 lines)
    - `interface DisplayItem { type; text?; html?; toolName?; ... }` (lines 87-96, ~10 lines)
    - Export all as named exports

### Step 3: Replace full-screen modal with Modal XL variant

18. **Dialog shell** (lines 347-452) -> Use `<Modal size="xl">` (after R14)
    - Currently: manual backdrop, escape key handler, fixed positioning
    - After R14: replace with `<Modal open={true} onClose={onClose} size="xl">` wrapping the content
    - Removes ~20 lines of boilerplate (backdrop click handler, escape key useEffect)

### Step 4: Replace auto-scroll with shared hook

19. **Auto-scroll pattern** (lines 152-162) -> Use `useAutoScroll` from `@/hooks/useAutoScroll` (after R09)
    - Currently: `useEffect` watching `messages.length` + `autoScroll` state + `handleScroll` callback
    - After R09: `const { scrollRef, handleScroll } = useAutoScroll(messages.length)`
    - Removes ~10 lines

### Step 5: Replace markdown class string

20. **AssistantMarkdown** (line 196) -> Use `<AssistantMarkdown>` component (after R05)
    - Replace duplicated `className="chat-assistant-content ..."` + `renderAssistantMarkdown()` call
    - After R05: `<AssistantMarkdown text={item.text} />`

### Result
- `CliSessionDialog.tsx` reduces from 455 to ~380 lines
- No new files created (all extractions use shared components from R04, R05, R09, R14)
- Type definitions move to `src/types/cli.ts` (~40 lines)

---

## File 6: Memory.tsx (448 lines -> ~220)

### Violations
- 3 utility functions inline (lines 23-46); `HealthBar` inline component (lines 50-94); `SearchResultCard` inline component (lines 96-116); `FileRow` inline component (lines 118-141); `FileEditor` 118-line inline component (lines 143-260) with own `useQuery`, `useEffect`, and keyboard listener; hardcoded `minHeight: '400px'` at line 427

### Step 1: Extract utility functions

21. **Memory helpers** (lines 23-46, ~24 lines) -> `src/utils/memoryUtils.ts`
    - `relativeDate(iso: string): string` (lines 23-34) — converts ISO date to relative time string ("2 hours ago")
    - `staleness(iso: string): 'fresh' | 'recent' | 'stale'` (lines 36-42) — categorizes file age for visual indicator
    - `uriToRelPath(uri: string): string` (lines 44-46) — strips URI prefix to get relative file path
    - After R17: `relativeDate` may be replaced by shared `formatRelative` from `@/infra/format-time`

### Step 2: Extract HealthBar

22. **HealthBar** (lines 50-94, ~45 lines) -> `src/components/memory/HealthBar.tsx`
    - Props: `{ stats: { total: number; fresh: number; recent: number; stale: number } }`
    - Renders: horizontal segmented bar with fresh/recent/stale proportions, legend, count labels
    - Pure presentational — no hooks or side effects

### Step 3: Extract SearchResultCard

23. **SearchResultCard** (lines 96-116, ~21 lines) -> `src/components/memory/SearchResultCard.tsx`
    - Props: `{ result: SearchResult; onClick: () => void }`
    - Renders: card with file name, snippet preview, relevance score
    - Uses `uriToRelPath` from `@/utils/memoryUtils`

### Step 4: Extract FileRow

24. **FileRow** (lines 118-141, ~24 lines) -> `src/components/memory/FileRow.tsx`
    - Props: `{ file: MemoryFile; selected: boolean; onClick: () => void }`
    - Renders: list row with file name, staleness indicator dot, relative date, size
    - Uses `relativeDate`, `staleness` from `@/utils/memoryUtils`

### Step 5: Extract FileEditor

25. **FileEditor** (lines 143-260, ~118 lines) -> `src/components/memory/FileEditor.tsx`
    - Props: `{ fileUri: string; onClose: () => void }`
    - Has own `useQuery` (lines 150-154): fetches file content by URI
    - Has `useEffect` (lines 156-161): syncs content state from query data
    - Has `useEffect` (lines 163-165): auto-focuses textarea on mount
    - Has `handleSave` (lines 167-180): saves content via service call
    - Has `useEffect` (lines 183-192): Cmd+S keyboard listener for save
    - Renders: file header with close button, textarea editor, save button with loading state
    - Import service functions from `@/services/MemoryService`

### Step 6: Simplify the main Memory page

26. After all extractions, `Memory.tsx` should contain:
    - Imports for all extracted components and utilities
    - The main `Memory` component (lines 264-447, ~184 lines) with:
      - State: search query, selected file, active tab
      - `useQuery` hooks for file list, search results, health stats
      - Debounced search input
      - Layout: sidebar file list + main content area (file editor or search results)
    - Estimated ~200-220 lines after extraction

### Result
- `Memory.tsx` reduces from 448 to ~220 lines
- New files: `src/utils/memoryUtils.ts` (~25 lines), `src/components/memory/HealthBar.tsx` (~50 lines), `src/components/memory/SearchResultCard.tsx` (~25 lines), `src/components/memory/FileRow.tsx` (~30 lines), `src/components/memory/FileEditor.tsx` (~125 lines)

---

## File 7: ProjectReport.tsx (440 lines -> ~250)

### Violations
- Duplicate `formatDuration` (lines 19-24) — canonical version at `infra/format-time/format-duration.ts`; duplicate `formatCost` (lines 26-28); `STAGE_EMOJIS` constant inline (lines 15-17); 4 inline sub-components (`ScoreBar`, `TaskTimeline`, `AttemptRows`, `MetricCard`); 3 `: any` violations at lines 124, 164, 397

### Step 1: Remove duplicate formatters

27. Delete `formatDuration` (lines 19-24) -> Import from `@/infra/format-time/format-duration`
    - This is one of 3 duplicates addressed by R03/R17
28. Delete `formatCost` (lines 26-28) -> Import from `@/ui/format`
    - Or create in `@/ui/format` if it doesn't exist yet

### Step 2: Extract sub-components

29. **ScoreBar** (lines 30-41, ~12 lines) -> `src/components/project/report/ScoreBar.tsx`
    - Props: `{ score: number; label: string }`
    - Renders: horizontal bar with percentage fill and label
    - Pure presentational

30. **TaskTimeline** (lines 327-382, ~56 lines) -> `src/components/project/report/TaskTimeline.tsx`
    - Props: `{ tasks: Task[]; stages: StageAnalytics[] }`
    - Renders: vertical timeline of tasks with duration bars, stage grouping
    - Uses `formatDuration` from `@/infra/format-time/format-duration`

31. **AttemptRows** (lines 386-417, ~32 lines) -> `src/components/project/report/AttemptRows.tsx`
    - Props: `{ attempts: Attempt[] }`
    - Renders: table rows for task attempt history with cost, duration, status
    - Contains `(a: any)` at line 397 — type with proper `Attempt` interface (after R01)

32. **MetricCard** (lines 421-439, ~19 lines) -> `src/components/project/report/MetricCard.tsx`
    - Props: `{ label: string; value: string | number; icon?: React.ComponentType; trend?: 'up' | 'down' }`
    - Renders: stat card with label, formatted value, optional icon and trend indicator
    - Generic enough for reuse

### Step 3: Fix type violations

33. Replace `analytics.stages.map((st: any) =>` at line 124 with typed `StageAnalytics` interface
34. Replace `analytics.engines.map((eng: any) =>` at line 164 with typed `EngineAnalytics` interface
35. Replace `attempts.map((a: any) =>` at line 397 with typed `Attempt` interface
    - Add `StageAnalytics`, `EngineAnalytics`, `Attempt` interfaces to `@/types/project.ts` (after R01)

### Result
- `ProjectReport.tsx` reduces from 440 to ~250 lines (main report + section rendering)
- New files: `src/components/project/report/ScoreBar.tsx` (~15 lines), `src/components/project/report/TaskTimeline.tsx` (~60 lines), `src/components/project/report/AttemptRows.tsx` (~35 lines), `src/components/project/report/MetricCard.tsx` (~25 lines)

---

## File 8: CanvasPanel.tsx (425 lines -> ~175)

### Violations
- `useAutoResize` hook defined inline (lines 68-94); `FillIndicator` inline component (lines 25-40); `CompletionRing` inline component (lines 43-65); `InlineAddForm` inline component (lines 97-130); `CanvasItemRow` 153-line inline component (lines 132-284); `as any` casts at lines 165 and 169 (`(window as any).__canvasUndoTimer`)

### Step 1: Extract custom hook

36. **useAutoResize** (lines 68-94, ~27 lines) -> `src/hooks/useAutoResize.ts`
    - Already structured as a custom hook
    - Function signature: `function useAutoResize(value: string): React.RefObject<HTMLTextAreaElement>`
    - Auto-resizes a textarea to fit content
    - Export as named export

### Step 2: Extract visual indicator components

37. **FillIndicator** (lines 25-40, ~16 lines) -> `src/components/ideas/FillIndicator.tsx`
    - Props: `{ count: number; max: number }`
    - Renders: small bar showing section fill level relative to max
    - Pure presentational

38. **CompletionRing** (lines 43-65, ~23 lines) -> `src/components/ideas/CompletionRing.tsx`
    - Props: `{ completed: number; total: number }`
    - Renders: circular progress ring with percentage
    - Pure presentational, uses SVG

### Step 3: Extract form component

39. **InlineAddForm** (lines 97-130, ~34 lines) -> `src/components/ideas/InlineAddForm.tsx`
    - Props: `{ onSubmit: (text: string) => void; onCancel: () => void; placeholder?: string }`
    - Internal state: text input value
    - Uses `useAutoResize` from `@/hooks/useAutoResize`
    - Renders: inline textarea with submit/cancel buttons

### Step 4: Extract CanvasItemRow

40. **CanvasItemRow** (lines 132-284, ~153 lines) -> `src/components/ideas/CanvasItemRow.tsx`
    - Props: `{ item: CanvasItem; section: string; onUpdate: (id, updates) => void; onDelete: (id) => void; flash?: boolean }`
    - Internal state: editing mode, delete confirmation, expanded tags
    - Has edit/delete handlers (lines 148-171)
    - Renders: item text with inline edit, tag chips, hover action buttons, delete confirmation
    - Uses `useAutoResize` from `@/hooks/useAutoResize`
    - Contains `(window as any).__canvasUndoTimer` at lines 165, 169 — replace with a module-scoped `let undoTimer: ReturnType<typeof setTimeout> | null` to eliminate `as any` casts

### Step 5: Simplify the main CanvasPanel

41. After all extractions, `CanvasPanel.tsx` should contain:
    - Imports for all extracted components
    - The main `CanvasPanel` component (lines 286-424, ~139 lines) with:
      - Props: `{ sections, items, onAdd, onUpdate, onDelete, flashIds? }`
      - State: collapsed sections, active add form
      - Section rendering loop with headers, `FillIndicator`, `CompletionRing`, `InlineAddForm`, `CanvasItemRow`
    - Estimated ~150-175 lines after extraction

### Result
- `CanvasPanel.tsx` reduces from 425 to ~175 lines
- New files: `src/hooks/useAutoResize.ts` (~30 lines), `src/components/ideas/FillIndicator.tsx` (~20 lines), `src/components/ideas/CompletionRing.tsx` (~25 lines), `src/components/ideas/InlineAddForm.tsx` (~40 lines), `src/components/ideas/CanvasItemRow.tsx` (~160 lines)

---

## Summary of New Files Created

| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/lib/gatewayUtils.ts` | Gateway URL/config utility functions | ~75 |
| `src/types/gateway.ts` | `ConnectOptions`, `PendingRequest` interfaces | ~15 |
| `src/types/project.ts` | All ProjectService type definitions | ~185 |
| `src/lib/logFormatting.ts` | `formatRawLogEntry` — pipeline log parser | ~55 |
| `src/types/pipeline.ts` | `PipelineState` interface | ~15 |
| `src/lib/pipelineEventHandlers.ts` | SSE event handler factory for pipeline runner | ~100 |
| `src/hooks/usePipelineHydration.ts` | Pipeline state hydration on mount | ~65 |
| `src/types/projectChat.ts` | All ProjectChatService type/constant definitions | ~145 |
| `src/types/cli.ts` | `CliEvent`, `AttemptInfo`, `DisplayItem` interfaces | ~40 |
| `src/utils/memoryUtils.ts` | `relativeDate`, `staleness`, `uriToRelPath` | ~25 |
| `src/components/memory/HealthBar.tsx` | Memory health bar visualization | ~50 |
| `src/components/memory/SearchResultCard.tsx` | Memory search result card | ~25 |
| `src/components/memory/FileRow.tsx` | Memory file list row | ~30 |
| `src/components/memory/FileEditor.tsx` | Memory file editor with save | ~125 |
| `src/components/project/report/ScoreBar.tsx` | Horizontal score bar | ~15 |
| `src/components/project/report/TaskTimeline.tsx` | Task timeline visualization | ~60 |
| `src/components/project/report/AttemptRows.tsx` | Task attempt history rows | ~35 |
| `src/components/project/report/MetricCard.tsx` | Reusable metric display card | ~25 |
| `src/hooks/useAutoResize.ts` | Auto-resize textarea hook | ~30 |
| `src/components/ideas/FillIndicator.tsx` | Section fill level indicator | ~20 |
| `src/components/ideas/CompletionRing.tsx` | Circular progress ring | ~25 |
| `src/components/ideas/InlineAddForm.tsx` | Inline add item form | ~40 |
| `src/components/ideas/CanvasItemRow.tsx` | Canvas item row with edit/delete | ~160 |

## Files Modified

| File | Change |
|------|--------|
| `src/services/GatewayService.ts` | Remove utility functions and types; add imports; reduce to ~380 lines |
| `src/services/ProjectService.ts` | Remove type definitions; replace fetchJson; reduce to ~310 lines |
| `src/hooks/usePipelineRunner.ts` | Remove formatters, log formatting, types; extract SSE handlers and hydration; reduce to ~300 lines |
| `src/services/ProjectChatService.ts` | Remove type definitions; replace fetchJson; reduce to ~290 lines |
| `src/components/project/CliSessionDialog.tsx` | Replace ToolBlock, Modal shell, auto-scroll, markdown; move types; reduce to ~380 lines |
| `src/pages/Memory.tsx` | Remove all sub-components and helpers; reduce to ~220 lines |
| `src/components/project/ProjectReport.tsx` | Remove sub-components and duplicate formatters; reduce to ~250 lines |
| `src/components/ideas/CanvasPanel.tsx` | Remove sub-components and hook; reduce to ~175 lines |

## Validation Checklist

### GatewayService
- [ ] WebSocket connection to gateway works
- [ ] Reconnection logic works after disconnect
- [ ] Terminal multiplexing over gateway works
- [ ] Chat streaming over gateway works

### ProjectService
- [ ] All service functions still exported and callable
- [ ] Type imports resolve from new `@/types/project` path
- [ ] Dashboard, pipeline, file, settings, analytics APIs all work

### usePipelineRunner
- [ ] Pipeline start/cancel works
- [ ] SSE log streaming works with formatted entries
- [ ] Pipeline hydration reconnects to active runs on page load
- [ ] Self-correction polling detects stuck pipelines
- [ ] Log clear works

### ProjectChatService
- [ ] All service functions still exported and callable
- [ ] Type imports resolve from new `@/types/projectChat` path
- [ ] Chat streaming works end-to-end
- [ ] Canvas CRUD operations work

### CliSessionDialog
- [ ] Dialog opens with correct task/session data
- [ ] Transcript tab shows CLI events with tool blocks
- [ ] Summary tab shows attempt history
- [ ] Auto-scroll works during live session
- [ ] Escape key closes dialog
- [ ] Markdown rendering works for assistant messages

### Memory
- [ ] Memory page loads with file list
- [ ] Health bar shows correct proportions
- [ ] Search works with debounced input
- [ ] File editor opens, edits, and saves
- [ ] Cmd+S keyboard shortcut saves in editor
- [ ] Staleness indicators show correct colors

### ProjectReport
- [ ] Report renders with all sections
- [ ] Task timeline shows correct durations
- [ ] Score bars render with correct percentages
- [ ] Attempt rows show cost and status
- [ ] Stage breakdown table populates

### CanvasPanel
- [ ] Canvas sections render with items
- [ ] Add item form works (inline add)
- [ ] Edit item works (inline edit with auto-resize)
- [ ] Delete item works (with confirmation)
- [ ] Fill indicator and completion ring update on changes
- [ ] Flash animation triggers on new extractions
- [ ] Section collapse/expand works

## Notes
- **R01 (types)** should be done first to add missing fields to `Task`, `Project`, and analytics types. This eliminates many `as any` casts in `ProjectReport.tsx` and enables proper typing in `ProjectService.ts`.
- **R02 (apiClient)** should be done first to provide the shared `fetchJson` helper. `ProjectService.ts`, `ProjectChatService.ts`, and `usePipelineRunner.ts` all have their own copies.
- **R03 (formatTokens/formatDuration dedup)** should be done first to remove duplicate formatters in `ProjectReport.tsx`.
- **R04 (ToolCallBlock)** must be done before `CliSessionDialog.tsx` extraction — `ToolBlock` at lines 49-83 is the third copy of this component.
- **R05 (AssistantMarkdown)** must be done before `CliSessionDialog.tsx` extraction — the markdown class string at line 196 is one of 7+ copies.
- **R09 (useAutoScroll)** should be done before `CliSessionDialog.tsx` extraction — the auto-scroll pattern at lines 152-162 is duplicated from `SessionViewerDialog.tsx`.
- **R14 (Modal XL)** should be done before `CliSessionDialog.tsx` extraction — the full-screen dialog shell at lines 347-452 should use `<Modal size="xl">`.
- **R17 (datetime consolidation)** should be done before `usePipelineRunner.ts` extraction — the duplicate `formatTime`/`formatTimeFromIso` at lines 39-47 should use the consolidated system.
- The type extraction for `ProjectService.ts` and `ProjectChatService.ts` (steps 5 and 14) create the largest line savings. These are low-risk, mechanical moves that can be done early.
- The `CanvasItemRow` uses `(window as any).__canvasUndoTimer` at lines 165 and 169 to debounce undo operations. Replace with a module-scoped variable to eliminate the `as any` casts without changing behavior.
- `useAutoResize` in `CanvasPanel.tsx` is already structured as a hook — it just needs to be moved to `src/hooks/`. Both `InlineAddForm` and `CanvasItemRow` use it.
