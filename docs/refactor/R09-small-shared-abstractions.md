# R09: useAutoScroll Hook & FormDialog Wrapper

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s):
  - `src/components/project/SessionViewerDialog.tsx` (380 lines) — auto-scroll logic at lines 264-275
  - `src/components/project/CliSessionDialog.tsx` (454 lines) — auto-scroll logic at lines 152-162
  - `src/pages/Prompts.tsx` (224 lines) — Modal+Input+Cancel/Save at lines 143, 183
  - `src/components/EditSessionLabelDialog.tsx` (74 lines) — Modal+Input+Cancel/Save at lines 53-69
  - `src/components/NewSessionDialog.tsx` (57 lines) — Modal+Input+Cancel/Save at lines 41-53
- Violations: Audit Section 5.6 identifies identical auto-scroll + manual scroll detection logic in 2 files. Audit Section 5.11 identifies the repeated Modal+Input+Cancel/Save dialog pattern across 4 files (5 instances).

## What To Do

### Part A: Extract useAutoScroll hook

#### Step 1: Create the hook file

Create `src/hooks/useAutoScroll.ts` with the following implementation:

```ts
import { useRef, useState, useCallback, useEffect } from 'react';

export function useAutoScroll(dep: unknown): {
  scrollRef: React.RefObject<HTMLDivElement>;
  autoScroll: boolean;
  handleScroll: () => void;
} {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [dep, autoScroll]);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 80);
  }, []);

  return { scrollRef, autoScroll, handleScroll };
}
```

The `dep` parameter replaces `messages.length` — each consumer passes its own dependency (e.g., `items.length`, `events.length`).

#### Step 2: Replace in SessionViewerDialog.tsx

In `src/components/project/SessionViewerDialog.tsx`:
- Remove `scrollRef` ref declaration, `autoScroll` state, the `useEffect` at lines 264-271, and the `handleScroll` callback at lines 272-275
- Add `import { useAutoScroll } from '@/hooks/useAutoScroll'`
- Replace with `const { scrollRef, autoScroll, handleScroll } = useAutoScroll(messages.length)`
- Keep the existing `onScroll={handleScroll}` and `ref={scrollRef}` JSX attributes unchanged

#### Step 3: Replace in CliSessionDialog.tsx

In `src/components/project/CliSessionDialog.tsx`:
- Remove `scrollRef` ref declaration, `autoScroll` state, the `useEffect` at lines 152-158, and the `handleScroll` callback at lines 159-162
- Add `import { useAutoScroll } from '@/hooks/useAutoScroll'`
- Replace with `const { scrollRef, autoScroll, handleScroll } = useAutoScroll(displayItems.length)` (CliSessionDialog uses `displayItems` as its scroll dependency)
- Keep the existing `onScroll={handleScroll}` and `ref={scrollRef}` JSX attributes unchanged

### Part B: Extract FormDialog component

#### Step 4: Create the FormDialog component

Create `src/components/ui/FormDialog.tsx`:

```tsx
import { Modal } from './Modal';
import { Button } from './Button';

interface FormDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: () => void;
  title: string;
  submitLabel?: string;    // default: "Save"
  cancelLabel?: string;    // default: "Cancel"
  loading?: boolean;
  children: React.ReactNode;
}

export function FormDialog({
  open, onClose, onSubmit, title,
  submitLabel = 'Save', cancelLabel = 'Cancel',
  loading = false, children,
}: FormDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        {children}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={loading}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
```

#### Step 5: Export from ui barrel

Add `export { FormDialog } from './FormDialog'` to `src/components/ui/index.ts`.

#### Step 6: Replace in Prompts.tsx

In `src/pages/Prompts.tsx`:
- Replace the edit dialog at line 143 (Modal + Input + Cancel/Save buttons) with `<FormDialog open={editOpen} onClose={() => setEditOpen(false)} onSubmit={handleEditSave} title="Edit Prompt">`
- Replace the add dialog at line 183 (Modal + Input + Cancel/Save buttons) with `<FormDialog open={addOpen} onClose={() => setAddOpen(false)} onSubmit={handleAddSave} title="Add Prompt">`
- Keep the `<Input>` elements as children of `<FormDialog>`

#### Step 7: Replace in EditSessionLabelDialog.tsx

In `src/components/EditSessionLabelDialog.tsx`:
- Replace the Modal + footer pattern at lines 53-69 with `<FormDialog open={open} onClose={onClose} onSubmit={handleSave} title="Rename Session">`
- Keep the `<Input>` as a child

#### Step 8: Replace in NewSessionDialog.tsx

In `src/components/NewSessionDialog.tsx`:
- Replace the Modal + footer pattern at lines 41-53 with `<FormDialog open={open} onClose={onClose} onSubmit={handleCreate} title="New Session" submitLabel="Create">`
- Keep the `<Input>` as a child

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/hooks/useAutoScroll.ts` | Shared auto-scroll with manual scroll detection | ~25 |
| `src/components/ui/FormDialog.tsx` | Reusable Modal + form footer wrapper | ~35 |

## Files Modified
| File | Change |
|------|--------|
| `src/components/project/SessionViewerDialog.tsx` | Replace inline auto-scroll logic with `useAutoScroll` hook |
| `src/components/project/CliSessionDialog.tsx` | Replace inline auto-scroll logic with `useAutoScroll` hook |
| `src/pages/Prompts.tsx` | Replace 2 inline dialog patterns with `<FormDialog>` |
| `src/components/EditSessionLabelDialog.tsx` | Replace inline dialog pattern with `<FormDialog>` |
| `src/components/NewSessionDialog.tsx` | Replace inline dialog pattern with `<FormDialog>` |
| `src/components/ui/index.ts` | Add `FormDialog` export |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] SessionViewerDialog auto-scrolls to bottom on new messages and stops when user scrolls up
- [ ] CliSessionDialog auto-scrolls to bottom on new events and stops when user scrolls up
- [ ] Prompts page edit/add dialogs open, accept input, and save correctly
- [ ] EditSessionLabelDialog renames session on submit
- [ ] NewSessionDialog creates session on submit
- [ ] All dialogs close on Cancel button and on backdrop click

## Notes
- The `useAutoScroll` hook uses a generic `dep: unknown` parameter rather than a specific type. This allows any consumer to pass whatever value triggers re-scroll (message count, event count, etc.). The `useEffect` dependency array includes `dep` so React tracks changes.
- The threshold value `80` (pixels from bottom) is hardcoded in both current implementations. If a future consumer needs a different threshold, add an optional `threshold` parameter to the hook.
- `FormDialog` deliberately does not handle form submission via `<form onSubmit>` — the current implementations all use button `onClick` handlers. If keyboard Enter-to-submit is needed later, wrap children in a `<form>` inside the component.
- The existing `Modal` component already handles backdrop click and Escape key, so `FormDialog` inherits that behavior.
