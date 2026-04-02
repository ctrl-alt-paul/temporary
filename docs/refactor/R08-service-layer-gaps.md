# R08: Service Layer Gaps & useChatDraft Hook

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R20, R21, R22, R23

## Current State
- File(s):
  - `src/services/TaskService.ts` (128 lines) — missing `runTask`, `abortTask`, `getTaskAttempts`
  - `src/services/ProjectChatService.ts` (467 lines) — missing `getBriefVersions`
  - `src/services/ChatService.ts` (326 lines) — missing draft load/save helpers
  - `src/pages/ProjectDetail.tsx` (2261 lines) — raw fetch calls at lines 1123-1133, 1136-1146, 621-627, 417-426
  - `src/pages/Chat.tsx` (2013 lines) — raw draft fetch at lines 396-412
  - `src/pages/ProjectChat.tsx` (1330 lines) — raw draft fetch at lines 490-507
  - `src/pages/IdeasLab.tsx` (808 lines) — raw draft fetch at lines 201-220
- Violations: Audit Section 4 identifies 4 raw API calls in ProjectDetail.tsx bypassing the service layer. Audit Section 5.14 identifies 3 duplicate draft persistence patterns across Chat.tsx, ProjectChat.tsx, and IdeasLab.tsx.

## What To Do

### Step 1: Add task execution methods to TaskService.ts

Add three new exported functions to `src/services/TaskService.ts`:

1. `runTask(taskId: string)` — wraps `POST /api/tasks/${taskId}/run`. Currently inlined in ProjectDetail.tsx at lines 1123-1133 (`handleRunTask`).
2. `abortTask(taskId: string)` — wraps `POST /api/tasks/${taskId}/abort`. Currently inlined in ProjectDetail.tsx at lines 1136-1146 (`handleStopTask`).
3. `getTaskAttempts(taskId: string)` — wraps `GET /api/tasks/${taskId}/attempts`. Currently inlined in ProjectDetail.tsx DeliverablePanel at lines 621-627.

Each function should use the existing `fetchJson` helper already present in TaskService.ts at line 7.

### Step 2: Add brief versions method to ProjectChatService.ts

Add one new exported function to `src/services/ProjectChatService.ts`:

1. `getBriefVersions(projectId: string)` — wraps `GET /api/project-chat/${projectId}/briefs`. Currently inlined in ProjectDetail.tsx BriefStageViewer at lines 417-426.

Use the existing `fetchJson` helper already present in ProjectChatService.ts at line 8.

### Step 3: Add draft persistence methods to ChatService.ts

Add two new exported functions to `src/services/ChatService.ts`:

1. `saveDraft(key: string, text: string)` — wraps `PUT /api/chat-draft/${key}` with JSON body `{ text }`. Currently inlined in Chat.tsx at lines 396-401 (`saveDraftToStorage`), ProjectChat.tsx at lines 490-497, and IdeasLab.tsx at lines 201-210.
2. `loadDraft(key: string): Promise<string>` — wraps `GET /api/chat-draft/${key}`, returns the `draft_text` field. Currently inlined in Chat.tsx at lines 404-412 (`loadDraftFromStorage`), ProjectChat.tsx at lines 499-507, and IdeasLab.tsx at lines 212-220.

### Step 4: Extract useChatDraft hook

Create `src/hooks/useChatDraft.ts` with the following signature:

```ts
export function useChatDraft(key: string): {
  draft: string;
  setDraft: (text: string) => void;
  saveDraft: () => Promise<void>;
  loadDraft: () => Promise<void>;
}
```

This hook should:
- Import `saveDraft` and `loadDraft` from `@/services/ChatService`
- Maintain local `draft` state via `useState`
- Debounce saves (the current implementations in Chat.tsx:396, ProjectChat.tsx:490, and IdeasLab.tsx:201 all save on blur/unmount)
- Load draft on mount via `useEffect`

### Step 5: Replace raw fetch calls in consumers

1. In `src/pages/ProjectDetail.tsx`:
   - Replace `handleRunTask` raw fetch (lines 1123-1133) with `import { runTask } from '@/services/TaskService'` and call `await runTask(taskId)`
   - Replace `handleStopTask` raw fetch (lines 1136-1146) with `await abortTask(taskId)`
   - Replace DeliverablePanel's raw `fetch('/api/tasks/${taskId}/attempts')` (lines 621-627) with `await getTaskAttempts(taskId)`
   - Replace BriefStageViewer's raw `fetch('/api/project-chat/${projectId}/briefs')` (lines 417-426) with `await getBriefVersions(projectId)` from `ProjectChatService`

2. In `src/pages/Chat.tsx`:
   - Replace `saveDraftToStorage` and `loadDraftFromStorage` (lines 396-412) with `useChatDraft` hook
   - Remove the inline draft logic from the ~28 useState block

3. In `src/pages/ProjectChat.tsx`:
   - Replace raw draft fetch (lines 490-507) with `useChatDraft` hook

4. In `src/pages/IdeasLab.tsx`:
   - Replace raw draft fetch (lines 201-220) with `useChatDraft` hook

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/hooks/useChatDraft.ts` | Shared hook for draft load/save/debounce | ~40 |

## Files Modified
| File | Change |
|------|--------|
| `src/services/TaskService.ts` | Add `runTask()`, `abortTask()`, `getTaskAttempts()` |
| `src/services/ProjectChatService.ts` | Add `getBriefVersions()` |
| `src/services/ChatService.ts` | Add `saveDraft()`, `loadDraft()` |
| `src/pages/ProjectDetail.tsx` | Replace 4 raw fetch calls with service imports |
| `src/pages/Chat.tsx` | Replace inline draft logic with `useChatDraft` hook |
| `src/pages/ProjectChat.tsx` | Replace inline draft logic with `useChatDraft` hook |
| `src/pages/IdeasLab.tsx` | Replace inline draft logic with `useChatDraft` hook |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Task run/abort still works from ProjectDetail stage view
- [ ] Task attempts load in DeliverablePanel
- [ ] Brief versions load in BriefStageViewer
- [ ] Chat draft persists across page navigation in Chat, ProjectChat, and IdeasLab
- [ ] Draft loads correctly on page mount for all three chat pages

## Notes
- The existing `fetchJson` helpers in TaskService.ts and ProjectChatService.ts already handle error throwing and JSON parsing. Use them directly rather than raw `fetch`.
- Chat.tsx has 28 `useState` hooks (audit Section 4). The `useChatDraft` extraction is a first step toward grouping these; further extraction into `useChatSession`/`useChatQueue` is tracked separately.
- The `saveDraft` debounce interval should match current behavior: Chat.tsx saves on blur, ProjectChat.tsx saves on blur, IdeasLab.tsx saves on unmount. A 500ms debounce in the hook plus a flush on unmount covers all cases.
- The `key` parameter for drafts follows the pattern: `chat` for Chat.tsx, `project-chat-${projectId}` for ProjectChat.tsx, and `ideas-${ideaId}` for IdeasLab.tsx.
