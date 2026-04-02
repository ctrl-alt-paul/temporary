# R04: Shared ToolCallBlock Component

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R21, R22

## Current State
- File(s): Three files implement the same expandable tool-call display (audit Section 5.4)
  - `src/pages/Chat.tsx` (2013 lines) -- `ToolCallBlock` at line 266 (~62 lines)
  - `src/components/project/SessionViewerDialog.tsx` (380 lines) -- `ToolCallBlock` at line 28
  - `src/components/project/CliSessionDialog.tsx` (454 lines) -- `ToolBlock` at line 49
- Violations: All three share the same pattern: expandable section with tool name, Wrench icon, ChevronDown/Up toggle, JSON-formatted input/result panes.

## What To Do

1. Create `src/components/chat/ToolCallBlock.tsx` with the shared component. The component props should be:
   ```ts
   interface ToolCallBlockProps {
     toolName: string
     input?: unknown
     result?: unknown
   }
   ```
2. The component implementation should include:
   - A clickable header row with `Wrench` icon (from `lucide-react`), the `toolName` text, and a `ChevronDown`/`ChevronUp` toggle icon.
   - A `useState<boolean>` for `expanded` (default `false`).
   - When expanded, show two panes:
     - **Input** pane: `<pre>` with `JSON.stringify(input, null, 2)` wrapped in a scrollable container.
     - **Result** pane: `<pre>` with `JSON.stringify(result, null, 2)` wrapped in a scrollable container.
   - Use the existing Tailwind classes from the `Chat.tsx:266` implementation as the baseline (it is the most complete copy).
3. In `src/pages/Chat.tsx`:
   - Delete the inline `ToolCallBlock` component (lines 266-328, ~62 lines).
   - Add `import { ToolCallBlock } from '@/components/chat/ToolCallBlock'` to imports.
   - Verify all JSX references to `<ToolCallBlock>` still work with the same props.
4. In `src/components/project/SessionViewerDialog.tsx`:
   - Delete the inline `ToolCallBlock` component (starting at line 28).
   - Add `import { ToolCallBlock } from '@/components/chat/ToolCallBlock'` to imports.
   - Verify prop names match (`toolName`, `input`, `result`). Adjust if needed.
5. In `src/components/project/CliSessionDialog.tsx`:
   - Delete the inline `ToolBlock` component (starting at line 49).
   - Add `import { ToolCallBlock } from '@/components/chat/ToolCallBlock'` to imports.
   - Rename JSX references from `<ToolBlock>` to `<ToolCallBlock>`.
   - Verify prop names match. The `CliSessionDialog` version may use slightly different prop names (e.g. `name` instead of `toolName`). Map them to the shared interface.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/chat/ToolCallBlock.tsx` | Shared expandable tool-call display with Wrench icon, expand/collapse toggle, and JSON input/result panes | ~65 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Chat.tsx` | Delete inline `ToolCallBlock` (lines 266-328, ~62 lines); add import from `@/components/chat/ToolCallBlock` |
| `src/components/project/SessionViewerDialog.tsx` | Delete inline `ToolCallBlock` (starting line 28); add import from `@/components/chat/ToolCallBlock` |
| `src/components/project/CliSessionDialog.tsx` | Delete inline `ToolBlock` (starting line 49); rename JSX from `<ToolBlock>` to `<ToolCallBlock>`; add import from `@/components/chat/ToolCallBlock` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -rn "function ToolCallBlock\|function ToolBlock\|const ToolCallBlock\|const ToolBlock" src/` returns only `src/components/chat/ToolCallBlock.tsx`
- [ ] Chat page: tool call messages expand/collapse correctly, show tool name with Wrench icon, display JSON input and result
- [ ] Session viewer dialog: tool call entries expand/collapse correctly
- [ ] CLI session dialog: tool call entries expand/collapse correctly

## Notes
- The three implementations may have minor differences in styling or structure. Use `Chat.tsx:266` as the primary reference since it is the most feature-complete. Diff the three to identify any unique behavior in the `SessionViewerDialog` or `CliSessionDialog` versions that should be preserved.
- The `CliSessionDialog` version is named `ToolBlock` (not `ToolCallBlock`). When replacing, search for all `<ToolBlock` references in that file.
- If any copy has additional props (e.g. a `className` override or `defaultExpanded`), add them as optional props to the shared component rather than dropping the functionality.
- The `lucide-react` icons (`Wrench`, `ChevronDown`, `ChevronUp`) are already used across the codebase, so no new dependency is needed.
