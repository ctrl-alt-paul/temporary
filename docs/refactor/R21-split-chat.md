# R21: Split Chat.tsx

**Phase:** 3
**Effort:** L
**Risk:** High
**Dependencies:** R01, R04, R05, R08
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/Chat.tsx` (2013 lines)
- Violations: 7 inline sub-components; 28 `useState` hooks in a single component (lines 437-484); entire chat UI duplicated for mobile (lines 1134-1526) and desktop (lines 1528-2013); raw fetch for draft persistence (lines 396-412); duplicate `formatTokens` (line 812); 2 inline type definitions (`PendingAttachment` at line 191, `QueuedMessage` at line 199); `: any` at line 434

## What To Do

### Step 1: Extract small sub-components

1. **CopyMessageButton** (lines 27-50, ~23 lines) -> `src/components/chat/CopyMessageButton.tsx`
   - Already a clean standalone component
   - Props: `{ text: string; className?: string }`
   - Uses `useState` for `copied` state, `navigator.clipboard.writeText`
   - Import icons: `Check`, `Copy` from `lucide-react`
   - Also move helper `getMessageCopyText` (lines 18-24) into same file or `src/utils/chatUtils.ts`
   - Export both as named exports

2. **MessageBlocks** (lines 54-131, ~77 lines) -> `src/components/chat/MessageBlocks.tsx`
   - `renderMessageBlocks` is a function returning JSX from message content blocks
   - Handles text blocks (with `renderAssistantMarkdown`), tool_use blocks, tool_result blocks, image blocks
   - After R04: import `ToolCallBlock` from `@/components/chat/ToolCallBlock`
   - After R05: import `AssistantMarkdown` from `@/components/chat/AssistantMarkdown`
   - Rename to `MessageBlocks` component or keep as render function — component preferred
   - Props: `{ content: ContentBlock[]; role: string; toolResults?: Map<string, string> }`

3. **ImageBlock** (lines 206-246, ~40 lines) -> `src/components/chat/ImageBlock.tsx`
   - Props: `{ data: string; mimeType: string; name?: string }`
   - Internal state: `expanded` (useState), `loadError` (useState)
   - Renders thumbnail with click-to-expand, error fallback with `ImageOff` icon
   - Export as named export

4. **ToolCallBlock** (lines 266-328) -> Already extracted in R04
   - After R04, replace the inline definition with import from `@/components/chat/ToolCallBlock`
   - Remove the ~62 lines from Chat.tsx

5. **AssistantMessageStats** (lines 331-383, ~52 lines) -> `src/components/chat/AssistantMessageStats.tsx`
   - Props: `{ message: ChatMessage; isExpanded: boolean; onToggle: () => void }`
   - Renders token usage, cost, model, timing metadata
   - Uses `ChevronDown`/`ChevronUp` icons, `Badge` component
   - Contains internal formatting logic for tokens/cost display

### Step 2: Extract utility function

6. **generateId** (lines 152-163, ~11 lines) -> `src/utils/id.ts`
   - UUID generation with `crypto.randomUUID()` fallback for non-secure contexts
   - Note: identical function exists in `GatewayService.ts` (line 9) — share the same util
   - Export as named export: `export function generateId(): string`

### Step 3: Extract draft persistence (uses R08 prerequisite)

7. **Draft persistence** (lines 386-436, ~50 lines) -> Use `useChatDraft` from R08
   - After R08 creates the `useChatDraft` hook, replace:
     - `saveDraftToStorage` (lines 396-401, raw `fetch('/api/chat-draft/...')` PUT)
     - `loadDraftFromStorage` (lines 404-412, raw `fetch('/api/chat-draft/...')` GET)
     - Queue recovery logic (lines 413-436)
   - The hook should handle: `{ draft, saveDraft, loadDraft, queuedMessages, addToQueue, drainQueue }`

### Step 4: Group useState hooks into custom hooks

8. **Group 28 useState hooks** (lines 437-484) into structured hooks:

   a. `src/hooks/useChatSession.ts` — session management state:
      ```ts
      export function useChatSession() {
        // sessions list, activeSessionId, editingSession, showNewDialog
        // sessionLabel, agents, activeAgent, prompts, activePrompt
        // Return: { sessions, activeSessionId, setActiveSessionId, ... }
      }
      ```
      Absorbs ~10 useState hooks related to session/agent/prompt selection

   b. `src/hooks/useChatQueue.ts` — message queue & sending state:
      ```ts
      export function useChatQueue() {
        // input, pendingAttachments, isSending, isAborting, streamingContent
        // expandedTools, expandedStats, queuedMessages, autoSendPending
        // Return: { input, setInput, isSending, sendMessage, abortMessage, ... }
      }
      ```
      Absorbs ~12 useState hooks related to message composition and streaming

   c. Voice-related state (lines 481-484): `isVoicePlaying`, `isMuted` — keep with existing `useVoiceInput` / `useVoiceTTS` hooks or create `useChatVoice` wrapper

### Step 5: Extract enrichedMessages helper

9. **enrichedMessages IIFE** (lines 522-543, ~21 lines) -> Extract to named function
   - Currently an IIFE inside the component that patches image data into assistant messages
   - Move to: `function enrichMessagesWithImages(messages: ChatMessage[], pendingAttachments: PendingAttachment[]): ChatMessage[]`
   - Place in `src/utils/chatUtils.ts` or keep as a local helper in the main Chat file

### Step 6: Unify duplicated mobile/desktop UI

10. **CRITICAL: Unify mobile (lines 1134-1526) and desktop (lines 1528-2013) renders**
    - Currently the ENTIRE chat UI is duplicated — ~780 lines of JSX appear twice
    - Extract shared sub-components that both layouts compose:

    a. `src/components/chat/ChatMessageList.tsx` (~150 lines)
       - Props: `{ messages, expandedTools, expandedStats, onToggleTool, onToggleStat, renderMessage }`
       - Renders the scrollable message list with auto-scroll behaviour
       - Both mobile and desktop use identical message rendering logic

    b. `src/components/chat/ChatSessionSidebar.tsx` (~120 lines)
       - Props: `{ sessions, activeSessionId, onSelect, onEdit, onNew, agents, prompts, ... }`
       - Session list with agent/prompt selectors
       - Desktop renders as persistent sidebar; mobile renders as slide-over panel

    c. `src/components/chat/ChatHeader.tsx` (~60 lines)
       - Props: `{ activeSession, onToggleSidebar, onNewSession, isDesktop }`
       - Session name, action buttons — layout differs but content identical

    d. Restructure main Chat component to:
       ```tsx
       return isDesktop ? (
         <DesktopChatLayout>
           <ChatSessionSidebar ... />
           <ChatMessageList ... />
           <ChatInputBar ... />
         </DesktopChatLayout>
       ) : (
         <MobileChatLayout>
           <ChatHeader ... />
           <ChatMessageList ... />
           <ChatInputBar ... />
         </MobileChatLayout>
       )
       ```

### Step 7: Move inline types to `src/types/`

11. Move `PendingAttachment` (line 191) and `QueuedMessage` (line 199) to `src/types/index.ts` or `src/types/chat.ts`
    - These are used by the draft hook and queue hook

### Step 8: Delete duplicate formatTokens

12. Remove local `formatTokens` function (line 812) — import from `@/ui/format` (covered by R03, but do it here if R03 is not yet done)

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/chat/CopyMessageButton.tsx` | Copy-to-clipboard button with check animation | ~30 |
| `src/components/chat/MessageBlocks.tsx` | Render message content blocks (text, tool, image) | ~80 |
| `src/components/chat/ImageBlock.tsx` | Image thumbnail with click-to-expand | ~45 |
| `src/components/chat/AssistantMessageStats.tsx` | Token/cost/model metadata display | ~55 |
| `src/components/chat/ChatMessageList.tsx` | Shared scrollable message list | ~150 |
| `src/components/chat/ChatSessionSidebar.tsx` | Session list + agent/prompt selectors | ~120 |
| `src/components/chat/ChatHeader.tsx` | Chat header bar (session name + actions) | ~60 |
| `src/utils/id.ts` | `generateId()` UUID utility | ~15 |
| `src/utils/chatUtils.ts` | `getMessageCopyText`, `enrichMessagesWithImages`, `extractTextFromEventMessage` | ~40 |
| `src/hooks/useChatSession.ts` | Session/agent/prompt selection state | ~80 |
| `src/hooks/useChatQueue.ts` | Message queue, sending state, streaming state | ~100 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Chat.tsx` | Remove ~1600 lines of extracted code; add imports; restructure to compose shared sub-components; reduce to ~400 lines |
| `src/types/index.ts` | Add `PendingAttachment` and `QueuedMessage` interfaces (or create `src/types/chat.ts`) |
| `src/services/GatewayService.ts` | Replace local `generateId()` (line 9) with import from `@/utils/id` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Chat page renders on desktop with sidebar, message list, input bar
- [ ] Chat page renders on mobile with header, message list, input bar, slide-over sidebar
- [ ] Session switching works (create, rename, delete sessions)
- [ ] Message sending works with streaming response display
- [ ] Tool call blocks expand/collapse correctly
- [ ] Image attachments display as thumbnails and expand on click
- [ ] Copy message button works (shows check icon briefly)
- [ ] Assistant message stats expand/collapse correctly
- [ ] Draft persistence works (navigate away and back, draft restored)
- [ ] Message queue works (messages queued while sending, drained after)
- [ ] Voice input and TTS still work
- [ ] Agent and prompt selectors function correctly
- [ ] Abort button stops streaming response

## Notes
- **R04 must be done first** to extract the shared `ToolCallBlock` component. Without it, you'd extract Chat.tsx's copy only to have it duplicated again.
- **R05 must be done first** to extract `AssistantMarkdown`. The `renderMessageBlocks` function uses the duplicated markdown class string (line 70) which should reference the shared component.
- **R08 must be done first** to create `useChatDraft` hook. Without it, draft persistence logic stays as raw fetch calls.
- **R01 should be done first** to move `PendingAttachment` and `QueuedMessage` types to the types directory.
- The mobile/desktop unification is the highest-value change in this refactor — it eliminates ~400 lines of pure duplication. However, it carries the most risk. Test both layouts thoroughly.
- The `items.filter((i: any) => i?.id && i?.message)` at line 434 should be typed properly after R01 adds the correct types.
- The 28 useState hooks grouping into `useChatSession` and `useChatQueue` is a judgment call — ensure the hook boundaries align with how state is actually used. Some state may be shared between "session" and "queue" concerns.
- `formatTokens` at line 812 is a duplicate of `ui/format.ts:89` — delete it and import. This is also covered by R03 but should be done during this split regardless.
