# R02: apiClient Extraction & Services Barrel

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R26

## Current State
- File(s): 7 service files each declare an identical `fetchJson` helper (audit Section 5.12); `src/services/index.ts` (12 lines) only exports 12 of 19 services (audit Section 6 "Service Layer Gaps")
- Violations: Copy-pasted `fetchJson` in `ProjectService.ts:7`, `TaskService.ts:7`, `OrchestratorService.ts:7`, `IdeasService.ts:7`, `ImpactService.ts:7`, `ProjectChatService.ts:8`, `DepartmentService.ts:7`. All share the same signature and implementation:
  ```ts
  async function fetchJson(path: string, opts?: RequestInit) {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Request failed' }))
      throw new Error(err.error || `HTTP ${res.status}`)
    }
    return res.json()
  }
  ```

## What To Do

### Part A: Create `apiClient.ts`

1. Create `src/services/apiClient.ts` with:
   ```ts
   const API_BASE = '/api'

   export async function fetchJson<T = unknown>(path: string, opts?: RequestInit): Promise<T> {
     const res = await fetch(`${API_BASE}${path}`, {
       headers: { 'Content-Type': 'application/json' },
       ...opts,
     })
     if (!res.ok) {
       const err = await res.json().catch(() => ({ error: 'Request failed' }))
       throw new Error(err.error || `HTTP ${res.status}`)
     }
     return res.json()
   }

   export { API_BASE }
   ```
2. Add a generic type parameter `<T>` to `fetchJson` so consumers can type return values without casts.

### Part B: Update 7 service files

3. In each of the following files, delete the local `fetchJson` function and the local `const API_BASE = '/api'` declaration. Add `import { fetchJson } from './apiClient'` at the top:
   - `src/services/ProjectService.ts` -- delete lines 5-17 (the `API_BASE` const and `fetchJson` function)
   - `src/services/TaskService.ts` -- delete lines 5-17
   - `src/services/OrchestratorService.ts` -- delete lines 5-17
   - `src/services/IdeasService.ts` -- delete lines 5-17
   - `src/services/ImpactService.ts` -- delete lines 5-17
   - `src/services/ProjectChatService.ts` -- delete lines 6-18
   - `src/services/DepartmentService.ts` -- delete lines 5-17
4. Verify each service's existing calls still work (they all call `fetchJson('/some-path', opts)` with the same API).

### Part C: Update services barrel

5. Open `src/services/index.ts`. Add exports for the 7 services missing from the barrel:
   ```ts
   export * from './ProjectService'
   export * from './TaskService'
   export * from './OrchestratorService'
   export * from './IdeasService'
   export * from './ImpactService'
   export * from './ProjectChatService'
   export * from './DepartmentService'
   ```
6. Also export the new `apiClient`:
   ```ts
   export { fetchJson, API_BASE } from './apiClient'
   ```

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/services/apiClient.ts` | Shared `fetchJson` helper and `API_BASE` constant | ~18 |

## Files Modified
| File | Change |
|------|--------|
| `src/services/ProjectService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/TaskService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/OrchestratorService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/IdeasService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/ImpactService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/ProjectChatService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/DepartmentService.ts` | Delete local `API_BASE` + `fetchJson` (~12 lines); add import from `./apiClient` |
| `src/services/index.ts` | Add exports for 7 missing services + apiClient |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -rn "function fetchJson" src/services/` returns only `apiClient.ts`
- [ ] `grep -rn "const API_BASE" src/services/` returns only `apiClient.ts`
- [ ] All 19 services are exported from `src/services/index.ts`
- [ ] Smoke test: navigate to Projects, Tasks, Ideas, and Settings pages to confirm API calls work

## Notes
- Some services (e.g. `ChatService.ts`, `SessionService.ts`, `LogService.ts`) use different fetch patterns (SSE streaming, custom headers, or different base URLs). Do NOT touch those in this pass -- only update the 7 files that use the identical `fetchJson` pattern.
- The `ProjectChatService.ts` has its `fetchJson` at line 8 (one line offset from the others at line 7) because it has an extra import line. The function body is identical.
- The generic `<T>` on the new `fetchJson` is optional for callers -- existing call sites that don't pass a type param will infer `unknown`, matching current behavior.
