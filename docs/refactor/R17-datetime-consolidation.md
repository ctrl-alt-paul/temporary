# R17: Date/Time Formatting Consolidation

**Phase:** 2
**Effort:** M
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s):
  - `src/services/dateTimeFormat.ts` (58 lines) -- canonical `formatDate`, `formatTime`, `formatDateTime` using en-AU locale
  - `src/infra/format-time/format-datetime.ts` (93 lines) -- competing `Intl.DateTimeFormat` with timezone support
  - `src/components/project/PipelineLogDialog.tsx` (345 lines) -- local duplicate formatters at lines 140-156
  - `src/hooks/usePipelineRunner.ts` (488 lines) -- own `formatTime()` and `formatTimeFromIso()` at lines 39-47
- Violations: 3 competing date/time formatting systems plus 10+ raw `new Date().toLocaleDateString()` calls scattered across the codebase. See frontend audit Section 5.2.

Raw inline date formatting calls found in:
| File | Line(s) |
|------|---------|
| `src/components/project/ProjectInfoTab.tsx` | 163 |
| `src/pages/ProjectChat.tsx` | 170 |
| `src/pages/Dashboard.tsx` | 307, 355 |
| `src/pages/ProjectDetail.tsx` | 294, 850, 1949 |
| `src/components/project/ProjectChatCanvas.tsx` | 540 |
| `src/components/ideas/IdeasList.tsx` | 52 |
| `src/components/project/ProjectReport.tsx` | 317 |
| `src/components/StatusBar/utils.ts` | 30, 43, 53 |

## What To Do

1. **Expand `src/services/dateTimeFormat.ts` to cover all use cases:**
   - Add `formatDateShort(input: DateTimeInput): string` -- for compact displays (e.g. "2 Apr" or "02/04").
   - Add `formatTimeShort(input: DateTimeInput): string` -- for HH:MM without seconds (used by PipelineLogDialog and usePipelineRunner).
   - Add `formatRelativeDate(input: DateTimeInput): string` -- for "Today", "Yesterday", or fallback to `formatDate()`. Check if `src/infra/format-time/format-relative.ts` (105 lines) already covers this and reuse/merge if so.
   - Add `formatDateTimeWithTimezone(input: DateTimeInput, timezone?: string): string` -- to cover the use case from `infra/format-time/format-datetime.ts` which uses `Intl.DateTimeFormat` with explicit timezone.
   - Keep the existing `formatDate`, `formatTime`, `formatDateTime` unchanged.
   - Export `DateTimeInput` type (already exported).

2. **Delete local duplicates in `PipelineLogDialog.tsx` (lines 140-156):**
   - Remove the local `formatTime` and any other date formatting functions defined at lines 140-156.
   - Replace with: `import { formatTimeShort } from '@/services/dateTimeFormat'` (or `formatTime` if seconds are acceptable).
   - Update all call sites within PipelineLogDialog.tsx to use the imported function.

3. **Delete local duplicates in `usePipelineRunner.ts` (lines 39-47):**
   - Remove `formatTime()` (line 39) and `formatTimeFromIso()` (line ~45).
   - Replace with: `import { formatTimeShort, formatTime } from '@/services/dateTimeFormat'`.
   - Update all call sites within the hook.

4. **Evaluate `src/infra/format-time/format-datetime.ts` (93 lines):**
   - If its only unique feature is timezone support, fold that into `services/dateTimeFormat.ts` as `formatDateTimeWithTimezone()` (step 1) and delete the file.
   - If other files in `src/infra/format-time/` (`format-duration.ts`, `format-relative.ts`) import from it, update their imports.
   - If the file has unique Intl.DateTimeFormat options not covered by the expanded `dateTimeFormat.ts`, merge those options in.

5. **Replace raw `new Date().toLocaleDateString()` in `ProjectInfoTab.tsx` (line 163):**
   - Add `import { formatDate } from '@/services/dateTimeFormat'`.
   - Replace `new Date(value).toLocaleDateString()` with `formatDate(value)`.

6. **Replace raw date formatting in `ProjectChat.tsx` (line 170):**
   - Add `import { formatDate } from '@/services/dateTimeFormat'`.
   - Replace inline date formatting with `formatDate(...)`.

7. **Replace raw date formatting in `Dashboard.tsx` (lines 307, 355):**
   - Add `import { formatDate } from '@/services/dateTimeFormat'`.
   - Replace both `new Date(...).toLocaleDateString()` calls with `formatDate(...)`.

8. **Replace raw date formatting in `ProjectDetail.tsx` (lines 294, 850, 1949):**
   - Add `import { formatDate } from '@/services/dateTimeFormat'`.
   - Replace all 3 `new Date(...).toLocaleDateString()` calls with `formatDate(...)`.

9. **Replace raw date formatting in `ProjectChatCanvas.tsx` (line 540):**
   - Add `import { formatDate } from '@/services/dateTimeFormat'`.
   - Replace `new Date(...).toLocaleDateString()` with `formatDate(...)`.

10. **Replace raw date formatting in `IdeasList.tsx` (line 52):**
    - Add `import { formatDate } from '@/services/dateTimeFormat'`.
    - Replace `new Date(...).toLocaleDateString()` with `formatDate(...)`.

11. **Replace raw date formatting in `ProjectReport.tsx` (line 317):**
    - Add `import { formatDate } from '@/services/dateTimeFormat'`.
    - Replace inline date formatting with `formatDate(...)`.

12. **Replace raw date formatting in `StatusBar/utils.ts` (lines 30, 43, 53):**
    - Add `import { formatDate, formatTime, formatDateTime } from '@/services/dateTimeFormat'`.
    - Replace all 3 inline date/time formatting calls with the appropriate imported function.

13. **Clean up `src/infra/format-time/` directory:**
    - After merging `format-datetime.ts` into `services/dateTimeFormat.ts`, check if `format-duration.ts` and `format-relative.ts` are still used independently.
    - If `format-relative.ts` functionality was merged into `dateTimeFormat.ts`, delete the file and update imports.
    - Keep `format-duration.ts` as-is (separate concern -- duration formatting, not date/time).

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `src/services/dateTimeFormat.ts` | Add `formatDateShort`, `formatTimeShort`, `formatRelativeDate`, `formatDateTimeWithTimezone` |
| `src/infra/format-time/format-datetime.ts` | Delete (merge into `services/dateTimeFormat.ts`) |
| `src/components/project/PipelineLogDialog.tsx` | Delete local formatTime (lines 140-156), import from `@/services/dateTimeFormat` |
| `src/hooks/usePipelineRunner.ts` | Delete `formatTime`/`formatTimeFromIso` (lines 39-47), import from `@/services/dateTimeFormat` |
| `src/components/project/ProjectInfoTab.tsx` | Replace raw `toLocaleDateString()` (line 163) with `formatDate()` |
| `src/pages/ProjectChat.tsx` | Replace raw date formatting (line 170) with `formatDate()` |
| `src/pages/Dashboard.tsx` | Replace raw date formatting (lines 307, 355) with `formatDate()` |
| `src/pages/ProjectDetail.tsx` | Replace raw date formatting (lines 294, 850, 1949) with `formatDate()` |
| `src/components/project/ProjectChatCanvas.tsx` | Replace raw date formatting (line 540) with `formatDate()` |
| `src/components/ideas/IdeasList.tsx` | Replace raw date formatting (line 52) with `formatDate()` |
| `src/components/project/ProjectReport.tsx` | Replace raw date formatting (line 317) with `formatDate()` |
| `src/components/StatusBar/utils.ts` | Replace raw date formatting (lines 30, 43, 53) with `formatDate`/`formatTime` |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] All dates display in DD/MM/YYYY format (en-AU) across the app
- [ ] Times display consistently with am/pm in user's timezone
- [ ] PipelineLogDialog timestamps render correctly
- [ ] StatusBar date/time displays are unchanged visually
- [ ] Dashboard date columns render correctly
- [ ] ProjectDetail dates render correctly (3 locations)
- [ ] No remaining imports from `@/infra/format-time/format-datetime`
- [ ] No remaining raw `new Date(...).toLocaleDateString()` calls (grep to verify)

## Notes
- The canonical service uses `en-AU` locale for DD/MM/YYYY format. All raw `toLocaleDateString()` calls currently use the browser's default locale, which may differ. This consolidation will standardise all dates to en-AU -- verify this is the intended behaviour with the product owner.
- `infra/format-time/format-relative.ts` (105 lines) handles relative time formatting ("2 hours ago", "just now"). This is a separate concern from date/time formatting and can remain in `infra/` or be moved to `services/` in a follow-up. Only merge it if `formatRelativeDate` overlaps significantly.
- `infra/format-time/format-duration.ts` (107 lines) handles duration formatting ("1h 23m"). This is unrelated to date/time formatting and should not be touched in this ticket. Duration consolidation is covered separately in audit Section 5.9.
- Some raw `toLocaleDateString()` calls may pass custom options (e.g. `{ month: 'short', day: 'numeric' }`). Check each call site to determine whether `formatDate()` or `formatDateShort()` is the correct replacement.
