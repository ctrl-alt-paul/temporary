# R14: Modal XL/Fullscreen Variant

**Phase:** 2
**Effort:** M
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R28

## Current State
- File(s): `src/components/ui/Modal.tsx` (59 lines)
- Violations: 3 dialog files implement full-screen modals from scratch instead of using `<Modal>`. Each repeats identical backdrop click handling (`onClick={(e) => e.target === backdropRef.current && onClose()}`), escape key handler (`useEffect` with `keydown` listener), fixed overlay className (`fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`), and close-button header pattern. See frontend audit Section 5.5.

Duplicating files:
| File | Lines | Current Lines |
|------|-------|---------------|
| `src/components/project/FileExplorerDialog.tsx` | 233-284 | 285 total |
| `src/components/project/SessionViewerDialog.tsx` | 287-379 | 380 total |
| `src/components/project/CliSessionDialog.tsx` | 347-452 | 454 total |

## What To Do

1. **Add `size` prop to `ModalProps` in `src/components/ui/Modal.tsx`:**
   - Add `size?: 'sm' | 'md' | 'lg' | 'xl' | 'fullscreen'` to the `ModalProps` interface (line 6).
   - Default `size` to `'md'` (preserving current `max-w-lg` behaviour).

2. **Create a size-class map inside `Modal.tsx`:**
   ```ts
   const sizeClasses: Record<string, string> = {
     sm: 'max-w-sm',
     md: 'max-w-lg',
     lg: 'max-w-2xl',
     xl: 'max-w-6xl w-full h-[90dvh]',
     fullscreen: 'max-w-none w-full h-[100dvh] sm:h-[95dvh]',
   }
   ```
   Replace the hardcoded `max-w-lg` on the `motion.div` (line 29) with `sizeClasses[size]`.

3. **Add Escape key handler to `Modal.tsx`:**
   - Add a `useEffect` inside `Modal` that listens for the `Escape` keydown event and calls `onClose()`. This is already handled by the 3 dialog files but not by `Modal` itself.
   ```ts
   useEffect(() => {
     if (!open) return
     const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
     window.addEventListener('keydown', handler)
     return () => window.removeEventListener('keydown', handler)
   }, [open, onClose])
   ```

4. **For `xl` and `fullscreen` sizes, adjust the inner layout:**
   - When `size` is `'xl'` or `'fullscreen'`, the content `<div>` (line 52) should use `overflow-auto` instead of `overflow-hidden` so that large content scrolls naturally.
   - Conditionally remove `items-end sm:items-center` on the outer wrapper (line 26) for fullscreen — use `items-stretch` or `items-center` only.

5. **Refactor `FileExplorerDialog.tsx` (lines 233-284):**
   - Remove the `backdropRef`, the manual `useEffect` for `Escape` key (around lines 233-240), and the custom outer `<div>` with `fixed inset-0 z-50 ...` (around line 243).
   - Wrap the dialog content with `<Modal open={open} onClose={onClose} title="File Explorer" size="xl">`.
   - Keep the inner file tree / editor content as `children` of `<Modal>`.
   - Add import: `import { Modal } from '@/components/ui/Modal'`.

6. **Refactor `SessionViewerDialog.tsx` (lines 287-379):**
   - Remove the `backdropRef`, the manual `useEffect` for `Escape` key, and the custom outer `<div>` with `fixed inset-0 z-50 ...`.
   - Wrap with `<Modal open={open} onClose={onClose} title={sessionTitle} size="xl">`.
   - Keep the message list and input area as `children`.
   - Add import: `import { Modal } from '@/components/ui/Modal'`.

7. **Refactor `CliSessionDialog.tsx` (lines 347-452):**
   - Remove the `backdropRef`, the manual `useEffect` for `Escape` key, and the custom outer `<div>` with `fixed inset-0 z-50 ...`.
   - Wrap with `<Modal open={open} onClose={onClose} title={sessionTitle} size="xl">`.
   - Keep the CLI session content as `children`.
   - Add import: `import { Modal } from '@/components/ui/Modal'`.

8. **Remove unused imports** from all 3 dialog files: `useRef` (if `backdropRef` was its only use), any `useEffect` that only handled `Escape`.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `src/components/ui/Modal.tsx` | Add `size` prop (`sm`/`md`/`lg`/`xl`/`fullscreen`), size-class map, Escape key handler |
| `src/components/project/FileExplorerDialog.tsx` | Replace custom backdrop/escape/header with `<Modal size="xl">` wrapper |
| `src/components/project/SessionViewerDialog.tsx` | Replace custom backdrop/escape/header with `<Modal size="xl">` wrapper |
| `src/components/project/CliSessionDialog.tsx` | Replace custom backdrop/escape/header with `<Modal size="xl">` wrapper |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] FileExplorerDialog opens and closes correctly (backdrop click, Escape key, X button)
- [ ] SessionViewerDialog opens and closes correctly with scrollable message list
- [ ] CliSessionDialog opens and closes correctly with scrollable CLI output
- [ ] Modal `size="md"` (default) renders identically to previous behaviour
- [ ] Modal `size="xl"` fills most of the viewport with proper padding
- [ ] Modal `size="fullscreen"` fills the full viewport on mobile

## Notes
- The existing `Modal` uses `framer-motion` for enter/exit animations. The 3 dialog files do not animate. After refactoring, the dialogs will gain enter/exit animations for free -- verify this feels right and does not interfere with content rendering (especially the xterm terminal in CliSessionDialog).
- `CliSessionDialog` renders an xterm `Terminal` instance. Ensure the `<Modal>` wrapper does not interfere with terminal focus or sizing. The terminal's `fit()` addon may need a `ResizeObserver` retrigger after the modal animation completes.
- The 3 dialogs use `bg-black/70` for the backdrop while `Modal` currently uses `bg-black/60`. Standardise on one value (recommend `bg-black/60` since it is the existing Modal default).
