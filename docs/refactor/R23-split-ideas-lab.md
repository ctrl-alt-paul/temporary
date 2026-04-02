# R23: Split IdeasLab.tsx

**Phase:** 3
**Effort:** M
**Risk:** Medium
**Dependencies:** R05, R07, R08
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/IdeasLab.tsx` (808 lines)
- Violations: `extractTextFromEventMessage` utility function inlined (lines 37-49); 60-line `applyExtractions` business logic inlined (lines 52-112); `PinToCanvasMenu` duplicated from ProjectChat.tsx (lines 122-154); raw fetch for draft persistence (lines 201-220); 63-line gateway event handler inlined (lines 346-409); 8 type-safety violations (`: any` at lines 42, 43, 347, 466; `as any` at lines 39, 274, 298, 377)

## What To Do

### Step 1: Extract utility function

1. **extractTextFromEventMessage** (lines 37-49, ~12 lines) -> `src/utils/chatUtils.ts`
   - Function signature: `function extractTextFromEventMessage(message: unknown): string | null`
   - Extracts text from gateway chat event payload, handling array `content` blocks, `.text`, and `.content` string forms
   - Contains `as any` at line 39 and `(b: any)` at lines 42-43
   - After R01, type the parameter properly instead of casting to `any`
   - If `chatUtils.ts` already exists (from R21), add to it; otherwise create it
   - Export as named export

### Step 2: Extract canvas extraction logic

2. **applyExtractions** (lines 52-112, ~60 lines) -> `src/utils/canvasExtractions.ts`
   - Function signature: `async function applyExtractions(extractions: Extraction[], ideaId: string, canvas: CanvasState, addCanvasItem, updateCanvasItem, deleteCanvasItem): Promise<Set<string>>`
   - Complex async logic that applies AI-extracted items to the canvas:
     - Iterates over `Extraction[]` from `parseExtractions()`
     - Matches extractions to existing canvas items by content similarity
     - Calls `addCanvasItem` / `updateCanvasItemApi` / `deleteCanvasItem` from `IdeasService`
     - Returns `Set<string>` of affected section IDs for flash animation
   - Alternatively, place in `src/services/IdeasService.ts` as it's business logic tied to the ideas domain
   - Import types: `Extraction`, `CanvasState`, `CanvasSection` from `@/services/IdeasService`

### Step 3: Replace duplicated PinToCanvasMenu (uses R07 prerequisite)

3. **PinToCanvasMenu** (lines 122-154) -> Already extracted in R07
   - After R07, replace inline definition with import from `@/components/chat/PinToCanvasMenu`
   - Remove ~32 lines
   - Verify prop interface matches: `{ sections, onPin, position }`

### Step 4: Replace draft persistence (uses R08 prerequisite)

4. **Draft load/save** (lines 201-220) -> Use `useChatDraft` from R08
   - Replace raw `fetch('/api/chat-draft/ideas-${ideaId}')` GET/PUT calls
   - Currently: `loadDraft` on idea selection, `saveDraft` on input change
   - After R08: `const { draft, saveDraft } = useChatDraft('ideas', ideaId)`
   - Remove ~20 lines

### Step 5: Extract gateway event handler

5. **Gateway event handler** (lines 346-409, ~63 lines) -> `src/hooks/useIdeasChatHandler.ts`
   - Currently: `gateway.onEvent(async (ev: any) => { ... })` at line 347
   - Handles events: `chat.message.complete`, `chat.message.delta`, `chat.error`
   - On `chat.message.complete`: calls `extractTextFromEventMessage`, `parseExtractions`, `applyExtractions`, updates messages, triggers flash animation
   - On `chat.message.delta`: updates streaming content
   - On `chat.error`: sets error state
   - Extract to custom hook:
     ```ts
     export function useIdeasChatHandler({
       ideaId,
       canvas,
       onNewMessage,
       onStreamDelta,
       onExtractionComplete,
       onError,
     }: UseIdeasChatHandlerOptions) {
       // Sets up gateway event listener
       // Returns: { isStreaming, streamingContent }
     }
     ```
   - The hook should:
     - Call `gateway.onEvent()` in a `useEffect` with proper cleanup
     - Import `extractTextFromEventMessage` from `@/utils/chatUtils`
     - Import `applyExtractions` from `@/utils/canvasExtractions`
     - Import `parseExtractions` from `@/services/IdeasService`
   - Contains `(ev: any)` at line 347, `(payload as any).message` at line 377, `status: status as any` at line 298 — type properly

### Step 6: Clean up type violations

6. Replace `const msg = message as any` at line 39 with proper `ContentBlock` typing
7. Replace `Object.fromEntries(...) as any` at line 274 with typed canvas state construction
8. Replace `status: status as any` at line 298 with proper status type
9. Replace `(payload as any).message` at line 377 with typed gateway event payload
10. Replace `updates: any` parameter at line 466 with `Partial<CanvasItem>`

### Step 7: Clean up remaining component

11. After all extractions, `IdeasLab.tsx` should contain:
    - Imports for all extracted modules
    - The main `IdeasLab` component with:
      - Route params and navigation
      - Queries for idea list, active idea, chat history, prompt state
      - Mutations for create/update/delete idea, send message, add/update/delete canvas items
      - Layout rendering: idea list view (no idea selected) vs. split panel (idea selected)
      - Mobile/desktop layout switching via `useIsDesktop`
    - Estimated ~400-450 lines after extraction

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/utils/canvasExtractions.ts` | `applyExtractions()` — applies AI extractions to ideas canvas | ~65 |
| `src/hooks/useIdeasChatHandler.ts` | Gateway event handler for ideas chat streaming + extraction | ~70 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/IdeasLab.tsx` | Remove ~350 lines of extracted code; add imports for new files + R07/R08 shared modules; reduce to ~450 lines |
| `src/utils/chatUtils.ts` | Add `extractTextFromEventMessage` function (create file if not already created by R21) |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Ideas Lab page loads with idea list view
- [ ] Creating a new idea works
- [ ] Selecting an idea opens split panel (desktop) or tabbed view (mobile)
- [ ] Chat message sending works with streaming response
- [ ] AI extractions are correctly applied to canvas sections
- [ ] Flash animation triggers on sections that received new extractions
- [ ] Pin-to-canvas menu works on assistant messages
- [ ] Canvas panel shows correct items per section
- [ ] Brief generation and retraction work
- [ ] Draft persistence: type message, switch ideas, return — draft restored
- [ ] Voice input and TTS still work
- [ ] Delete idea with confirmation works

## Notes
- **R05 (AssistantMarkdown)** must be done first — the duplicated markdown class string appears at line 552 and should use the shared component.
- **R07 (PinToCanvasMenu)** must be done first — the component is duplicated from `ProjectChat.tsx` (lines 122-154).
- **R08 (useChatDraft)** must be done first — draft load/save at lines 201-220 uses raw fetch.
- The `applyExtractions` function is tightly coupled to the `IdeasService` API (`addCanvasItem`, `updateCanvasItemApi`, `deleteCanvasItem`). Consider whether it belongs in `utils/` (pure logic) or `services/` (side-effectful). Since it calls service functions passed as arguments, `utils/` is appropriate.
- The gateway event handler at lines 346-409 has a cleanup function at the end of the `useEffect`. Ensure the extracted hook properly returns the cleanup to unsubscribe from gateway events.
- `IdeasLab.tsx` also imports and uses `CanvasPanel` from `@/components/ideas/CanvasPanel` and `IdeasList` from `@/components/ideas/IdeasList` — these are already separate files and don't need extraction here. `CanvasPanel` (424 lines) is addressed separately in R28.
- The `Object.fromEntries(...) as any` at line 274 constructs a `CanvasState` from sections. After R01 adds proper canvas types, this cast can be removed by explicitly typing the construction.
