# R15: ErrorCard, EmptyState & ListSkeleton Components

**Phase:** 2
**Effort:** M
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R20-R28

## Current State
- File(s):
  - `src/pages/Activity.tsx` (127 lines) -- custom `ActivitySkeleton` at lines 41-54, WifiOff error card, "No activity yet" empty state
  - `src/pages/Sessions.tsx` (207 lines) -- custom `SessionsSkeleton` at lines 78-92, WifiOff error card, "No active sessions" empty state
  - `src/pages/Credits.tsx` (290 lines) -- `SkeletonBlock` at line 229
  - `src/pages/Prompts.tsx` (224 lines) -- "Loading..." text, error text, "No prompts yet" empty
  - `src/pages/Projects.tsx` (240 lines) -- animate-pulse divs, error state, empty state
  - `src/pages/Dashboard.tsx` (646 lines) -- `CardSkeleton` x4
  - `src/pages/OrgChart.tsx` (531 lines) -- animate-pulse divs
  - `src/pages/Memory.tsx` (447 lines) -- "No results" / "No files found"
  - `src/pages/Analytics.tsx` (309 lines) -- "No projects with data yet"
  - `src/components/ui/Skeleton.tsx` (44 lines) -- existing shared `<Skeleton>` and `<CardSkeleton>`
- Violations: 8+ pages independently implement the same `isLoading ? skeleton : error ? errorCard : empty ? emptyState : content` tri-pattern. Error cards in Activity.tsx and Sessions.tsx are identical (WifiOff icon + retry button). Skeleton list patterns in Activity.tsx:41-54, Sessions.tsx:78-92, and Credits.tsx:229 all use the same `[...Array(N)].map` with `<Skeleton>` composites. See frontend audit Sections 5.7 and 5.8.

## What To Do

1. **Create `src/components/ui/ErrorCard.tsx`:**
   - Export `ErrorCard` component with props: `{ error: Error | { message: string }; onRetry?: () => void; className?: string }`.
   - Render the exact pattern from Activity.tsx/Sessions.tsx (audit Section 5.7):
     ```tsx
     <Card><CardContent className="py-12 text-center">
       <div className="flex flex-col items-center gap-3">
         <WifiOff className="w-8 h-8 text-accent-red" />
         <p className="text-text-primary font-medium">Connection Error</p>
         <p className="text-text-secondary text-sm">{error.message}</p>
         {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>}
       </div>
     </CardContent></Card>
     ```
   - Imports: `Card`, `CardContent` from `@/components/ui/Card`, `Button` from `@/components/ui/Button`, `WifiOff` from `lucide-react`.

2. **Create `src/components/ui/EmptyState.tsx`:**
   - Export `EmptyState` component with props: `{ icon?: LucideIcon; message: string; description?: string; action?: ReactNode; className?: string }`.
   - Render a centered container with optional icon (default size `w-10 h-10 text-text-tertiary`), message text (`text-text-secondary`), optional description, and optional action slot (e.g. a button).
   - This replaces 8+ ad-hoc empty state implementations across Activity ("No activity yet"), Sessions ("No active sessions"), Prompts ("No prompts yet"), Projects, Memory ("No results" / "No files found"), Analytics ("No projects with data yet"), and others.

3. **Create `src/components/ui/ListSkeleton.tsx`:**
   - Export `ListSkeleton` component with props: `{ rows?: number; showAvatar?: boolean; className?: string }`.
   - Default `rows` to `5`.
   - Render `[...Array(rows)].map` producing skeleton rows using the existing `<Skeleton>` from `@/components/ui/Skeleton`.
   - When `showAvatar` is true, include a `<Skeleton className="w-10 h-10 rounded-full" />` (matching the circular skeleton in `ActivitySkeleton` and `SessionsSkeleton`).
   - Each row includes 2-3 `<Skeleton>` bars of varying widths for text lines.

4. **Optionally create `src/components/ui/QueryStateWrapper.tsx`:**
   - Export `QueryStateWrapper` with props: `{ isLoading: boolean; error: Error | null; isEmpty: boolean; onRetry?: () => void; skeleton?: ReactNode; emptyMessage?: string; emptyIcon?: LucideIcon; children: ReactNode }`.
   - Composes the tri-pattern: `isLoading ? (skeleton ?? <ListSkeleton />) : error ? <ErrorCard error={error} onRetry={onRetry} /> : isEmpty ? <EmptyState message={emptyMessage} icon={emptyIcon} /> : children`.

5. **Refactor `Activity.tsx`:**
   - Delete `ActivitySkeleton` function (lines 41-54).
   - Replace the loading branch with `<ListSkeleton rows={10} showAvatar />`.
   - Replace the error branch (WifiOff + retry) with `<ErrorCard error={error} onRetry={() => refetch()} />`.
   - Replace the empty state with `<EmptyState message="No activity yet" />`.
   - Add imports: `import { ErrorCard } from '@/components/ui/ErrorCard'`, `import { EmptyState } from '@/components/ui/EmptyState'`, `import { ListSkeleton } from '@/components/ui/ListSkeleton'`.

6. **Refactor `Sessions.tsx`:**
   - Delete `SessionsSkeleton` function (lines 78-92).
   - Replace the loading branch with `<ListSkeleton rows={5} showAvatar />`.
   - Replace the error branch (WifiOff + retry) with `<ErrorCard error={error} onRetry={() => refetch()} />`.
   - Replace the empty state with `<EmptyState message="No active sessions" />`.
   - Add same imports as step 5.

7. **Refactor `Credits.tsx`:**
   - Delete `SkeletonBlock` (line 229).
   - Replace with `<ListSkeleton rows={3} />` or appropriate usage.
   - Add import: `import { ListSkeleton } from '@/components/ui/ListSkeleton'`.

8. **Refactor remaining pages** (Prompts, Projects, Dashboard, OrgChart, Memory, Analytics):
   - Replace each ad-hoc loading/error/empty pattern with the new components.
   - For pages that use `CardSkeleton` (Dashboard.tsx), keep using `<CardSkeleton>` -- only replace list-style skeletons.
   - Add appropriate imports to each file.

9. **Export all new components from a barrel** (optional):
   - If `src/components/ui/index.ts` exists, add exports for `ErrorCard`, `EmptyState`, `ListSkeleton`, `QueryStateWrapper`.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/ui/ErrorCard.tsx` | Reusable connection error card with retry button | ~30 |
| `src/components/ui/EmptyState.tsx` | Reusable empty state with icon, message, and optional action | ~35 |
| `src/components/ui/ListSkeleton.tsx` | Reusable skeleton list with configurable row count and avatar | ~30 |
| `src/components/ui/QueryStateWrapper.tsx` | (Optional) Composes loading/error/empty tri-pattern | ~25 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Activity.tsx` | Delete `ActivitySkeleton`, use `ErrorCard`, `EmptyState`, `ListSkeleton` |
| `src/pages/Sessions.tsx` | Delete `SessionsSkeleton`, use `ErrorCard`, `EmptyState`, `ListSkeleton` |
| `src/pages/Credits.tsx` | Delete `SkeletonBlock`, use `ListSkeleton` |
| `src/pages/Prompts.tsx` | Replace inline loading/error/empty with shared components |
| `src/pages/Projects.tsx` | Replace animate-pulse divs and inline error/empty with shared components |
| `src/pages/Dashboard.tsx` | Replace inline error handling (keep `CardSkeleton`) |
| `src/pages/OrgChart.tsx` | Replace animate-pulse divs with `ListSkeleton` or `CardSkeleton` |
| `src/pages/Memory.tsx` | Replace "No results" / "No files found" with `EmptyState` |
| `src/pages/Analytics.tsx` | Replace "No projects with data yet" with `EmptyState` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Activity page shows skeleton, error card with retry, and empty state correctly
- [ ] Sessions page shows skeleton, error card with retry, and empty state correctly
- [ ] Credits page shows skeleton correctly
- [ ] All other refactored pages render loading/error/empty states identically to before
- [ ] `ErrorCard` retry button triggers refetch successfully
- [ ] `EmptyState` renders with and without icon/action props

## Notes
- The `ErrorCard` pattern currently uses `WifiOff` from lucide-react. Consider making the icon configurable for non-network errors, but default to `WifiOff` to match the current design.
- Some pages (Dashboard, OrgChart) only implement loading skeletons without error/empty handling. Only replace what exists -- do not add error handling that was not there before.
- The `QueryStateWrapper` is optional. If it makes the page code significantly cleaner, use it. If a page has custom logic between states (e.g. Dashboard shows partial data while loading), skip it and use the individual components.
- `ListSkeleton` should use the existing `<Skeleton>` primitive from `@/components/ui/Skeleton` to stay consistent with the design system.
