# R07: PinToCanvasMenu Deduplication

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R22, R23

## Current State
- File(s): Two identical `PinToCanvasMenu` components in two page files (audit Sections 5.13 and 4)
  - `src/pages/ProjectChat.tsx` (1330 lines) -- `PinToCanvasMenu` at lines 56-88 (~32 lines)
  - `src/pages/IdeasLab.tsx` (808 lines) -- `PinToCanvasMenu` at lines 122-154 (~32 lines)
- Violations: Both are identical components allowing the user to pin chat messages to canvas sections. They share the same props, rendering, and behavior.

## What To Do

1. Create `src/components/chat/PinToCanvasMenu.tsx` with the shared component. Copy the implementation from `ProjectChat.tsx:56-88` as the baseline (both copies are identical):
   ```tsx
   // Expected props interface (verify from source):
   interface PinToCanvasMenuProps {
     sections: Array<{ id: string; title: string }>
     onPin: (sectionId: string) => void
     onPinNew: () => void
   }

   export function PinToCanvasMenu({ sections, onPin, onPinNew }: PinToCanvasMenuProps) {
     // ... implementation from ProjectChat.tsx lines 56-88
   }
   ```
2. Verify the exact props by reading both copies. Typical props include:
   - A list of canvas sections to pin to (with id and title)
   - A callback for pinning to an existing section
   - A callback for creating a new section and pinning to it
   - Possibly a `messageId` or `messageText` prop
3. If the two copies have any differences (e.g. slightly different prop names or an extra feature in one), merge them into a single interface that supports both use cases.

4. In `src/pages/ProjectChat.tsx`:
   - Delete the inline `PinToCanvasMenu` component (lines 56-88, ~32 lines).
   - Add `import { PinToCanvasMenu } from '@/components/chat/PinToCanvasMenu'` to the imports.
   - Verify all JSX references to `<PinToCanvasMenu>` still work with the same props.

5. In `src/pages/IdeasLab.tsx`:
   - Delete the inline `PinToCanvasMenu` component (lines 122-154, ~32 lines).
   - Add `import { PinToCanvasMenu } from '@/components/chat/PinToCanvasMenu'` to the imports.
   - Verify all JSX references to `<PinToCanvasMenu>` still work with the same props.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/chat/PinToCanvasMenu.tsx` | Shared dropdown/popover menu for pinning chat messages to canvas sections | ~35 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/ProjectChat.tsx` | Delete inline `PinToCanvasMenu` (lines 56-88, ~32 lines); add import from `@/components/chat/PinToCanvasMenu` |
| `src/pages/IdeasLab.tsx` | Delete inline `PinToCanvasMenu` (lines 122-154, ~32 lines); add import from `@/components/chat/PinToCanvasMenu` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -rn "function PinToCanvasMenu\|const PinToCanvasMenu" src/` returns only `src/components/chat/PinToCanvasMenu.tsx`
- [ ] Project Chat page: clicking "Pin to Canvas" on a message shows the section list; pinning to an existing section works; creating a new section and pinning works
- [ ] Ideas Lab page: same pin-to-canvas functionality works correctly
- [ ] Both pages: pinned content appears in the canvas panel after pinning

## Notes
- The `PinToCanvasMenu` likely uses icons from `lucide-react` (e.g. `Pin`, `Plus`, `ChevronDown`) and possibly a popover/dropdown pattern. Verify which icons are used and ensure they are imported in the new file.
- The component may rely on a parent-provided callback that interacts with the canvas service (e.g. `ProjectChatService.addCanvasItem` or `IdeasService.addCanvasItem`). The shared component should remain presentation-only (receiving callbacks as props), not importing service functions directly. This keeps it usable by both ProjectChat and IdeasLab which have different canvas services.
- Both copies are noted as "identical" in the audit. If during implementation you discover minor differences, prefer the `ProjectChat.tsx` version as the baseline and adjust the `IdeasLab.tsx` call site to match the shared interface.
