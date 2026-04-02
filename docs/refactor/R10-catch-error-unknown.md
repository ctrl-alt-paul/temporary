# R10: catch(error: unknown) Frontend Cleanup

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s):
  - `src/services/ModelService.ts` (44 lines) — `catch (error: any)` at line 36
  - `src/services/SessionService.ts` (137 lines) — `catch (error: any)` at lines 75, 94, 108, 129
  - `src/services/LogService.ts` (121 lines) — `catch (error: any)` at line 103
  - `src/services/ChatService.ts` (326 lines) — `catch (error: any)` at lines 269, 296, 318
  - `src/services/AgentService.ts` (80 lines) — `catch (error: any)` at lines 58, 72
  - `src/services/CronService.ts` (30 lines) — `catch (error: any)` at lines 8, 22
  - `src/components/project/StageSettingsDialog.tsx` (750 lines) — `catch (e: any)` at line 713
  - `src/components/project/ImportProjectModal.tsx` (339 lines) — `catch (err: any)` at lines 66, 93, 127
  - `src/components/project/ApplyReviewDialog.tsx` (316 lines) — `catch (err: any)` at line 120
  - `src/pages/ProjectDetail.tsx` (2261 lines) — `catch (e: any)` at lines 1357, 1370, 1377, 2126
- Violations: Audit Section 3 identifies 62 `: any` annotations total, of which at least 21 are `catch (error: any)` or `catch (e: any)` or `catch (err: any)` in service and component files. This task addresses the catch-block subset specifically.

## What To Do

### Step 1: Define the replacement pattern

Every `catch (error: any)` or `catch (e: any)` or `catch (err: any)` must become `catch (error: unknown)` (or `catch (e: unknown)` / `catch (err: unknown)` — keep the existing variable name for minimal diff).

Where the error message is accessed, replace direct `.message` access with the safe pattern:

```ts
// Before:
catch (error: any) {
  console.error('Failed:', error.message);
}

// After:
catch (error: unknown) {
  console.error('Failed:', error instanceof Error ? error.message : String(error));
}
```

### Step 2: Fix service files (14 catch blocks)

**`src/services/ModelService.ts`** — line 36:
- Change `catch (error: any)` to `catch (error: unknown)`
- Replace `error.message` with `error instanceof Error ? error.message : String(error)`

**`src/services/SessionService.ts`** — lines 75, 94, 108, 129:
- Change all 4 `catch (error: any)` to `catch (error: unknown)`
- Replace each `error.message` access with the safe pattern

**`src/services/LogService.ts`** — line 103:
- Change `catch (error: any)` to `catch (error: unknown)`
- Replace `error.message` with the safe pattern

**`src/services/ChatService.ts`** — lines 269, 296, 318:
- Change all 3 `catch (error: any)` to `catch (error: unknown)`
- Replace each `error.message` access with the safe pattern

**`src/services/AgentService.ts`** — lines 58, 72:
- Change both `catch (error: any)` to `catch (error: unknown)`
- Replace each `error.message` access with the safe pattern

**`src/services/CronService.ts`** — lines 8, 22:
- Change both `catch (error: any)` to `catch (error: unknown)`
- Replace each `error.message` access with the safe pattern

### Step 3: Fix component files (7 catch blocks)

**`src/components/project/StageSettingsDialog.tsx`** — line 713:
- Change `catch (e: any)` to `catch (e: unknown)`
- The current code does `alert(e.message)` — replace with `alert(e instanceof Error ? e.message : String(e))`

**`src/components/project/ImportProjectModal.tsx`** — lines 66, 93, 127:
- Change all 3 `catch (err: any)` to `catch (err: unknown)`
- Replace each `err.message` access with `err instanceof Error ? err.message : String(err)`

**`src/components/project/ApplyReviewDialog.tsx`** — line 120:
- Change `catch (err: any)` to `catch (err: unknown)`
- Replace `err.message` with `err instanceof Error ? err.message : String(err)`

**`src/pages/ProjectDetail.tsx`** — lines 1357, 1370, 1377, 2126:
- Change all 4 `catch (e: any)` to `catch (e: unknown)`
- Line 1357: `alert('Cannot claim task: ' + e.message)` becomes `alert('Cannot claim task: ' + (e instanceof Error ? e.message : String(e)))`
- Lines 1370, 1377, 2126: `alert(e.message)` becomes `alert(e instanceof Error ? e.message : String(e))`

### Step 4: Scan for any remaining catch(: any) blocks

Run a grep across `src/` for `catch\s*\(\w+:\s*any\)` to find any instances not listed above. The audit found 62 total `: any` annotations — some may be in files not explicitly listed. Fix any additional `catch (xxx: any)` patterns found using the same approach.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `src/services/ModelService.ts` | `catch (error: any)` -> `catch (error: unknown)` at line 36 |
| `src/services/SessionService.ts` | `catch (error: any)` -> `catch (error: unknown)` at lines 75, 94, 108, 129 |
| `src/services/LogService.ts` | `catch (error: any)` -> `catch (error: unknown)` at line 103 |
| `src/services/ChatService.ts` | `catch (error: any)` -> `catch (error: unknown)` at lines 269, 296, 318 |
| `src/services/AgentService.ts` | `catch (error: any)` -> `catch (error: unknown)` at lines 58, 72 |
| `src/services/CronService.ts` | `catch (error: any)` -> `catch (error: unknown)` at lines 8, 22 |
| `src/components/project/StageSettingsDialog.tsx` | `catch (e: any)` -> `catch (e: unknown)` at line 713 |
| `src/components/project/ImportProjectModal.tsx` | `catch (err: any)` -> `catch (err: unknown)` at lines 66, 93, 127 |
| `src/components/project/ApplyReviewDialog.tsx` | `catch (err: any)` -> `catch (err: unknown)` at line 120 |
| `src/pages/ProjectDetail.tsx` | `catch (e: any)` -> `catch (e: unknown)` at lines 1357, 1370, 1377, 2126 |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -r "catch.*: any" src/` returns zero results
- [ ] Error messages still display correctly in alerts and console logs
- [ ] ImportProjectModal error handling still shows user-visible messages on scan/import failure

## Notes
- This task specifically targets `catch` blocks only. The remaining `: any` annotations (e.g., `Record<string, any>`, function parameters typed as `any`, `as any` casts) are separate concerns tracked in other refactor docs.
- The `error instanceof Error ? error.message : String(error)` pattern is the standard TypeScript approach. Do NOT use a helper function for this — inline the ternary. A helper adds unnecessary abstraction for a one-liner.
- Some catch blocks re-throw the error (e.g., `throw new Error(...)` with `error.message`). These need the same `instanceof` guard when accessing `.message`.
- Be careful with `ImportProjectModal.tsx` line 106 which has `let project: any` — that is NOT a catch block and is out of scope for this task.
- The `alert()` calls in ProjectDetail.tsx (lines 1357, 1370, 1377, 2126) and StageSettingsDialog.tsx (line 713) are not ideal UX but are not in scope for this refactor — just fix the type annotation.
