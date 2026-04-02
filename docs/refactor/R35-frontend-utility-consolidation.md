# R35: Frontend Utility Directory Consolidation

**Phase:** 4
**Effort:** M
**Risk:** Medium
**Dependencies:** All Phase 3 frontend splits (R20-R28)
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s):
  - `src/lib/utils.ts` (6 lines) -- only exports `cn()` helper
  - `src/ui/format.ts` (111 lines) -- `formatTokens`, `formatCost`, `formatDurationHuman` re-exports, `stripAssistantInternalScaffolding` re-export
  - `src/ui/markdown.ts` (20 lines) -- `renderAssistantMarkdown`
  - `src/infra/format-time/format-datetime.ts` (93 lines)
  - `src/infra/format-time/format-duration.ts` (107 lines)
  - `src/infra/format-time/format-relative.ts` (105 lines)
  - `src/shared/text/assistant-visible-text.ts` (51 lines)
  - `src/shared/text/code-regions.ts` (36 lines)
  - `src/shared/text/reasoning-tags.ts` (97 lines)
- Violations: Frontend audit Section 7 "Problems" item 1: "Four overlapping utility directories: `lib/`, `ui/`, `infra/`, `shared/` all contain non-component utility code with unclear boundaries." Total: 9 utility files across 4 directories with no clear separation of concerns.

## What To Do

### Step 1: Create target directory structure under `src/lib/`

The `src/lib/` directory already exists with `utils.ts`. Create the two subdirectories:

```
mkdir -p src/lib/format-time
mkdir -p src/lib/text
```

### Step 2: Move `src/ui/format.ts` to `src/lib/format.ts`

1. Copy `src/ui/format.ts` to `src/lib/format.ts`.
2. Update the internal imports inside the moved file:
   - Change `import { formatDurationHuman } from "@/infra/format-time/format-duration"` to `import { formatDurationHuman } from "@/lib/format-time/format-duration"`
   - Change `import { formatRelativeTimestamp } from "@/infra/format-time/format-relative"` to `import { formatRelativeTimestamp } from "@/lib/format-time/format-relative"`
   - Change `import { stripAssistantInternalScaffolding } from "@/shared/text/assistant-visible-text"` to `import { stripAssistantInternalScaffolding } from "@/lib/text/assistant-visible-text"`
3. Delete `src/ui/format.ts`.

### Step 3: Move `src/ui/markdown.ts` to `src/lib/markdown.ts`

1. Copy `src/ui/markdown.ts` to `src/lib/markdown.ts`.
2. Delete `src/ui/markdown.ts`.

### Step 4: Move `src/infra/format-time/` contents to `src/lib/format-time/`

1. Copy `src/infra/format-time/format-datetime.ts` to `src/lib/format-time/format-datetime.ts`.
2. Copy `src/infra/format-time/format-duration.ts` to `src/lib/format-time/format-duration.ts`.
3. Copy `src/infra/format-time/format-relative.ts` to `src/lib/format-time/format-relative.ts`.
4. Delete `src/infra/format-time/` directory entirely.
5. Delete `src/infra/` directory if empty.

### Step 5: Move `src/shared/text/` contents to `src/lib/text/`

1. Copy `src/shared/text/assistant-visible-text.ts` to `src/lib/text/assistant-visible-text.ts`.
2. Copy `src/shared/text/code-regions.ts` to `src/lib/text/code-regions.ts`.
3. Copy `src/shared/text/reasoning-tags.ts` to `src/lib/text/reasoning-tags.ts`.
4. Delete `src/shared/text/` directory entirely.
5. Delete `src/shared/` directory if empty.

### Step 6: Update all `@/ui/markdown` imports (8 files)

Change `from '@/ui/markdown'` to `from '@/lib/markdown'` in:
- `src/pages/Chat.tsx` (line 12)
- `src/pages/IdeasLab.tsx` (line 28)
- `src/pages/ProjectChat.tsx` (line 35)
- `src/pages/ProjectDetail.tsx` (line 39)
- `src/components/project/ProjectInfoTab.tsx` (line 14)
- `src/components/project/CliSessionDialog.tsx` (line 9)
- `src/components/project/ProjectReport.tsx` (line 13)
- `src/components/project/SessionViewerDialog.tsx` (line 11)

### Step 7: Update all `@/ui/format` imports

At time of writing no files import directly from `@/ui/format` (the format module is consumed internally by other utility files). However, after R03 (format dedup) completes, files may import from `@/ui/format`. Search for any remaining `@/ui/format` imports and update to `@/lib/format`.

### Step 8: Update internal cross-references

The file `src/lib/format.ts` (formerly `src/ui/format.ts`) imports from `@/infra/format-time/` and `@/shared/text/`. These were already updated in Step 2. Verify no other files import from the old paths:
- Search for `@/infra/` -- should return zero results
- Search for `@/shared/` -- should return zero results

### Step 9: The `@/lib/utils` imports do NOT change

The 40 files that import `cn` from `@/lib/utils` are unaffected since `src/lib/utils.ts` stays in place.

### Step 10: Delete empty source directories

1. Delete `src/ui/` (should be empty after Steps 2-3).
2. Delete `src/infra/` (should be empty after Step 4).
3. Delete `src/shared/` (should be empty after Step 5).

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/lib/format.ts` | Moved from `src/ui/format.ts` -- formatting utilities | 111 |
| `src/lib/markdown.ts` | Moved from `src/ui/markdown.ts` -- markdown rendering | 20 |
| `src/lib/format-time/format-datetime.ts` | Moved from `src/infra/format-time/` | 93 |
| `src/lib/format-time/format-duration.ts` | Moved from `src/infra/format-time/` | 107 |
| `src/lib/format-time/format-relative.ts` | Moved from `src/infra/format-time/` | 105 |
| `src/lib/text/assistant-visible-text.ts` | Moved from `src/shared/text/` | 51 |
| `src/lib/text/code-regions.ts` | Moved from `src/shared/text/` | 36 |
| `src/lib/text/reasoning-tags.ts` | Moved from `src/shared/text/` | 97 |

## Files Modified
| File | Change |
|------|--------|
| `src/lib/format.ts` | Update 3 internal imports from `@/infra/` and `@/shared/` to `@/lib/` |
| `src/pages/Chat.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/pages/IdeasLab.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/pages/ProjectChat.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/pages/ProjectDetail.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/components/project/ProjectInfoTab.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/components/project/CliSessionDialog.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/components/project/ProjectReport.tsx` | `@/ui/markdown` -> `@/lib/markdown` |
| `src/components/project/SessionViewerDialog.tsx` | `@/ui/markdown` -> `@/lib/markdown` |

## Files Deleted
| File | Reason |
|------|--------|
| `src/ui/format.ts` | Moved to `src/lib/format.ts` |
| `src/ui/markdown.ts` | Moved to `src/lib/markdown.ts` |
| `src/infra/format-time/format-datetime.ts` | Moved to `src/lib/format-time/` |
| `src/infra/format-time/format-duration.ts` | Moved to `src/lib/format-time/` |
| `src/infra/format-time/format-relative.ts` | Moved to `src/lib/format-time/` |
| `src/shared/text/assistant-visible-text.ts` | Moved to `src/lib/text/` |
| `src/shared/text/code-regions.ts` | Moved to `src/lib/text/` |
| `src/shared/text/reasoning-tags.ts` | Moved to `src/lib/text/` |
| `src/ui/` (directory) | Empty after moves |
| `src/infra/` (directory) | Empty after moves |
| `src/shared/` (directory) | Empty after moves |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -r '@/ui/' src/` returns zero results
- [ ] `grep -r '@/infra/' src/` returns zero results
- [ ] `grep -r '@/shared/' src/` returns zero results
- [ ] `src/ui/`, `src/infra/`, `src/shared/` directories no longer exist
- [ ] `cn()` imports from `@/lib/utils` still resolve (40 files)
- [ ] Markdown rendering works on Chat, ProjectChat, ProjectDetail, IdeasLab pages
- [ ] Format functions (`formatTokens`, `formatCost`, `formatDurationHuman`) still work

## Notes
- This is a pure move/rename refactor with zero logic changes. The only code edit is updating 3 import paths inside the moved `format.ts` file.
- The `@/lib/` path alias should already be configured in `tsconfig.json` / `vite.config.ts` since `src/lib/utils.ts` is imported by 40 files.
- If any Phase 3 splits (R20-R28) introduced new imports from `@/ui/`, `@/infra/`, or `@/shared/`, those must also be updated. Do a full codebase search before committing.
- The `src/ui/` directory should not be confused with `src/components/ui/` which contains UI components (Badge, Button, Card, etc.) and is NOT part of this refactor.
