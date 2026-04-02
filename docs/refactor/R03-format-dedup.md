# R03: Format Function Deduplication

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s): 5 files with duplicate `formatTokens`, 3 files with duplicate `formatDuration`/`formatElapsed` (audit Sections 5.1 and 5.9)
- Violations: Canonical `formatTokens` exists at `src/ui/format.ts:89` but 5 local copies exist. Canonical `formatDuration` variants exist at `src/infra/format-time/format-duration.ts` but 3 local copies exist.

### `formatTokens` duplicates (audit Section 5.1)
| File | Line |
|------|------|
| `src/ui/format.ts` | 89 (canonical) |
| `src/pages/Chat.tsx` | 812 |
| `src/pages/Sessions.tsx` | 10 |
| `src/pages/Dashboard.tsx` | 50 |
| `src/pages/Analytics.tsx` | 33 |
| `src/components/project/SessionViewerDialog.tsx` | 20 |

### `formatDuration` / `formatElapsed` duplicates (audit Section 5.9)
| File | Line |
|------|------|
| `src/infra/format-time/format-duration.ts` | -- (canonical, 4 variants) |
| `src/pages/Analytics.tsx` | 34 |
| `src/components/project/ProjectReport.tsx` | 19 |
| `src/components/project/PipelineLogDialog.tsx` | 159 (`formatElapsed`) |

## What To Do

### Part A: Delete `formatTokens` copies

1. In `src/pages/Chat.tsx`:
   - Delete the local `formatTokens` function at line 812 (~5 lines).
   - Add `import { formatTokens } from '@/ui/format'` to the existing imports.
2. In `src/pages/Sessions.tsx`:
   - Delete the local `formatTokens` function at line 10 (~5 lines).
   - Add `import { formatTokens } from '@/ui/format'` to the existing imports.
3. In `src/pages/Dashboard.tsx`:
   - Delete the local `formatTokens` function at line 50 (~5 lines).
   - Add `import { formatTokens } from '@/ui/format'` to the existing imports.
4. In `src/pages/Analytics.tsx`:
   - Delete the local `formatTokens` function at line 33 (~5 lines).
   - Add `import { formatTokens } from '@/ui/format'` to the existing imports.
5. In `src/components/project/SessionViewerDialog.tsx`:
   - Delete the local `formatTokens` function at line 20 (~5 lines).
   - Add `import { formatTokens } from '@/ui/format'` to the existing imports.

### Part B: Delete `formatDuration` / `formatElapsed` copies

6. Check which variant from `src/infra/format-time/format-duration.ts` matches the local copies (likely `formatDurationShort` or `formatDurationCompact`). The local copies typically format seconds into `Xh Ym Zs` strings.
7. In `src/pages/Analytics.tsx`:
   - Delete the local `formatDuration` function at line 34 (~5 lines).
   - Add `import { formatDurationShort } from '@/infra/format-time/format-duration'` (or the matching variant).
   - Update call sites to use the imported function name.
8. In `src/components/project/ProjectReport.tsx`:
   - Delete the local `formatDuration` function at line 19 (~5 lines).
   - Add `import { formatDurationShort } from '@/infra/format-time/format-duration'`.
   - Update call sites to use the imported function name.
9. In `src/components/project/PipelineLogDialog.tsx`:
   - Delete the local `formatElapsed` function at line 159 (~5 lines).
   - Add `import { formatDurationShort } from '@/infra/format-time/format-duration'`.
   - Replace `formatElapsed(...)` calls with `formatDurationShort(...)` (or whichever canonical variant matches the output format).

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Chat.tsx` | Delete local `formatTokens` (~5 lines at line 812); add import from `@/ui/format` |
| `src/pages/Sessions.tsx` | Delete local `formatTokens` (~5 lines at line 10); add import from `@/ui/format` |
| `src/pages/Dashboard.tsx` | Delete local `formatTokens` (~5 lines at line 50); add import from `@/ui/format` |
| `src/pages/Analytics.tsx` | Delete local `formatTokens` (~5 lines at line 33) and `formatDuration` (~5 lines at line 34); add imports from `@/ui/format` and `@/infra/format-time/format-duration` |
| `src/components/project/SessionViewerDialog.tsx` | Delete local `formatTokens` (~5 lines at line 20); add import from `@/ui/format` |
| `src/components/project/ProjectReport.tsx` | Delete local `formatDuration` (~5 lines at line 19); add import from `@/infra/format-time/format-duration` |
| `src/components/project/PipelineLogDialog.tsx` | Delete local `formatElapsed` (~5 lines at line 159); add import from `@/infra/format-time/format-duration`; rename call sites |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -rn "function formatTokens" src/` returns only `src/ui/format.ts`
- [ ] `grep -rn "function formatDuration" src/` returns only `src/infra/format-time/format-duration.ts`
- [ ] `grep -rn "function formatElapsed" src/` returns empty
- [ ] Spot check: Sessions page still shows token counts formatted correctly (e.g. "1.2K", "3M")
- [ ] Spot check: Analytics page still shows duration formatted correctly
- [ ] Spot check: Pipeline log dialog still shows elapsed time formatted correctly

## Notes
- The canonical `formatTokens` in `ui/format.ts` is slightly more robust than the local copies (handles `null`/`undefined`, uses `Number.isFinite` guard). The local copies use a simpler `if (value >= 1000000)` check. This means switching to the canonical version is strictly better, but verify that no call site passes `null` without expecting the `"0"` fallback.
- The local `formatDuration` copies may have subtly different output formats (e.g. `"2h 15m"` vs `"2h15m"` vs `"2 hours 15 minutes"`). Compare the canonical variants in `format-duration.ts` before choosing which one to import. If none match exactly, add a new variant to the canonical file rather than keeping a local copy.
- The `formatElapsed` function in `PipelineLogDialog.tsx:159` may accept different input types (e.g. milliseconds vs seconds, or a start/end Date pair). Verify the input contract matches the chosen canonical variant.
