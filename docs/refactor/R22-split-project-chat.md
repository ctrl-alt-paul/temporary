# R22: Split ProjectChat.tsx

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R04, R05, R07, R08
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/ProjectChat.tsx` (1330 lines)
- Violations: 5 inline sub-components; raw fetch for draft persistence (lines 490-507); 92-line SSE message handler inlined in component (lines 557-649); duplicated desktop/mobile chat panels (lines 1177-1313); `as any` casts at lines 437 and 449; `: any` at lines 455 and 742; duplicate `formatTokens` function (line 46)

## What To Do

### Step 1: Extract inline sub-components

1. **PinToCanvasMenu** (lines 56-88) -> Already extracted in R07
   - After R07, replace inline definition with import from `@/components/chat/PinToCanvasMenu`
   - Remove ~32 lines

2. **AnalysisProgressCard** (lines 93-115, ~22 lines) -> `src/components/project/AnalysisProgressCard.tsx`
   - Props: `{ status: string; message?: string }`
   - Renders analysis progress indicator with spinner and status text
   - Uses `Loader2` icon from `lucide-react`, `cn` from `@/lib/utils`
   - Export as named export

3. **SessionHistoryDropdown** (lines 119-204, ~85 lines) -> `src/components/project/SessionHistoryDropdown.tsx`
   - Props: `{ sessions: ProjectChatSession[]; activeSessionId: string; onSelect: (id: string) => void; onNew: () => void; onRename: (id: string, label: string) => void; onDelete: (id: string) => void }`
   - Internal state: `isOpen` (useState), `editingId` (useState), `editLabel` (useState)
   - Renders dropdown with session list, click-to-select, rename/delete actions
   - Uses `History`, `ChevronDown`, `Clock`, `Trash2`, `Check`, `Plus` icons
   - Uses `cn` from `@/lib/utils`

4. **SessionTranscriptViewer** (lines 208-330, ~122 lines) -> `src/components/project/SessionTranscriptViewer.tsx`
   - Props: `{ session: ProjectChatSession; messages: ProjectChatMessage[]; onClose: () => void }`
   - Has own internal rendering of message list with assistant markdown
   - After R05: use `AssistantMarkdown` from `@/components/chat/AssistantMarkdown` (currently uses the duplicated class string at lines 303, 882)
   - After R04: use shared `ToolCallBlock` if tool calls are rendered
   - Uses `renderAssistantMarkdown` from `@/ui/markdown`

5. **OverflowMenu** (lines 334-379, ~45 lines) -> `src/components/project/OverflowMenu.tsx`
   - Props: `{ onClear: () => void; onExport: () => void; onToggleCanvas: () => void; canvasVisible: boolean; additionalItems?: MenuItem[] }`
   - Internal state: `isOpen` (useState)
   - Renders three-dot menu (`MoreVertical` icon) with dropdown items
   - Uses `MoreVertical`, `Trash2`, `RefreshCw` icons

### Step 2: Extract draft persistence (uses R08 prerequisite)

6. **Draft load/save** (lines 490-507) -> Use `useChatDraft` from R08
   - Replace raw `fetch('/api/chat-draft/project-chat-${projectId}')` GET/PUT calls
   - Currently: `loadDraft` at component mount, `saveDraft` on input change with debounce
   - After R08: `const { draft, saveDraft } = useChatDraft('project-chat', projectId)`

### Step 3: Extract SSE streaming hook

7. **sendChatMessage** (lines 557-649, ~92 lines) -> `src/hooks/useProjectChatStream.ts`
   - This function handles the complete SSE streaming lifecycle:
     - Calls `streamChatMessage()` from `ProjectChatService`
     - Processes `StreamEvent` objects: `message_start`, `content_block_delta`, `message_stop`, `error`
     - Updates streaming content state, handles auto-retry on failure
     - Drains message queue after completion
   - Extract to a custom hook:
     ```ts
     export function useProjectChatStream(projectId: string, sessionId: string) {
       // Returns: { sendMessage, isStreaming, streamingContent, abortStream }
     }
     ```
   - The hook should accept callbacks for: `onMessageComplete`, `onError`, `onStreamUpdate`
   - Absorbs related state: `isSending`, `streamingContent`, `abortController`

### Step 4: Extract shared ChatMessageList

8. **Unify desktop/mobile chat panels** (lines 1177-1313)
   - Desktop renders messages at lines ~900-1100, mobile at lines ~1177-1313
   - Extract shared `src/components/chat/ProjectChatMessageList.tsx` (~100 lines):
     ```tsx
     export function ProjectChatMessageList({
       messages, streamingContent, isStreaming,
       onPinToCanvas, renderMessage,
     }: ProjectChatMessageListProps)
     ```
   - Both layouts compose: `ProjectChatMessageList` + `ChatInputBar` + conditional `ProjectChatCanvas`
   - Main component becomes layout switcher:
     ```tsx
     return isDesktop ? (
       <div className="flex h-full">
         <div className="flex-1 flex flex-col">
           <ChatHeader ... />
           <ProjectChatMessageList ... />
           <ChatInputBar ... />
         </div>
         {showCanvas && <ProjectChatCanvas ... />}
       </div>
     ) : (
       <MobileProjectChatLayout>
         <ProjectChatMessageList ... />
         <ChatInputBar ... />
       </MobileProjectChatLayout>
     )
     ```

### Step 5: Clean up type violations

9. Replace `projectQuery.data?.project as any` at line 437 with proper typing (after R01)
10. Replace `Object.fromEntries(...) as any` at line 449 with typed canvas state
11. Replace `project?.tasks?.some((t: any) =>` at line 455 with proper `Task` type
12. Replace `updates: any` parameter at line 742 with `Partial<ProjectCanvasItem>`
13. Remove duplicate `formatTokens` (line 46) — import from `@/ui/format`
14. Remove duplicate `formatCost` (line 40) — import from shared utility

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/project/AnalysisProgressCard.tsx` | Analysis progress indicator | ~25 |
| `src/components/project/SessionHistoryDropdown.tsx` | Session list dropdown with CRUD actions | ~90 |
| `src/components/project/SessionTranscriptViewer.tsx` | Read-only session transcript viewer | ~125 |
| `src/components/project/OverflowMenu.tsx` | Three-dot overflow menu component | ~50 |
| `src/hooks/useProjectChatStream.ts` | SSE streaming hook for project chat | ~100 |
| `src/components/chat/ProjectChatMessageList.tsx` | Shared message list for project chat (desktop + mobile) | ~100 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/ProjectChat.tsx` | Remove ~900 lines of extracted code; add imports; restructure layout; reduce to ~430 lines |
| `src/services/ProjectChatService.ts` | No change if R08 already added `getBriefVersions` — verify exports are sufficient |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Project chat page loads with correct project context
- [ ] Session history dropdown: create, select, rename, delete sessions
- [ ] Message sending with SSE streaming works (text appears incrementally)
- [ ] Pin-to-canvas menu appears on hover over assistant messages
- [ ] Canvas panel shows/hides correctly on desktop and mobile
- [ ] Analysis trigger works (progress card appears during analysis)
- [ ] Overflow menu actions work (clear chat, export, toggle canvas)
- [ ] Draft persistence: type message, navigate away, return — draft restored
- [ ] Desktop layout: chat left + canvas right with resizable split
- [ ] Mobile layout: chat tab + canvas tab navigation
- [ ] Abort streaming works (stop button cancels SSE)
- [ ] Apply review dialog opens correctly from canvas

## Notes
- **R04 (ToolCallBlock)** must be done first — `SessionTranscriptViewer` renders tool calls using the duplicated pattern.
- **R05 (AssistantMarkdown)** must be done first — the duplicated markdown class string appears at lines 303, 882, 1203, 1290 (4 copies within this single file).
- **R07 (PinToCanvasMenu)** must be done first — the component is duplicated from `IdeasLab.tsx` and should be shared.
- **R08 (useChatDraft)** must be done first — draft load/save at lines 490-507 uses raw fetch.
- The `streamChatMessage` function from `ProjectChatService` returns an async iterator of `StreamEvent` objects. The extracted `useProjectChatStream` hook should handle the iterator consumption and state updates.
- `SessionHistoryDropdown` has click-outside-to-close behaviour — ensure the event listener cleanup is properly handled in the extracted component.
- The `formatCost` helper (line 40) and `formatTokens` (line 46) are local duplicates. Import from `@/ui/format` instead.
- Watch for the `ApplyReviewDialog` import — it's already a separate component but is heavily integrated with canvas state. Ensure the prop interface is clean after extraction.
