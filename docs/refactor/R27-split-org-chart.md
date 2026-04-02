# R27: Split OrgChart.tsx

**Phase:** 3
**Effort:** M
**Risk:** Low
**Dependencies:** R16, R26
**Blocked by:** None
**Unblocks:** R36

## Current State
- File(s): `src/pages/OrgChart.tsx` (532 lines)
- Violations: `DEPT_CONFIG` 58-line constant (lines 19-76) with 6 department configurations; `Toggle` inline component (lines 80-92) — **duplicate of `ToggleSwitch` in DevOps.tsx**; `ModelSelector` inline component (lines 96-123); `VLine` and `Dot` decorative components (lines 127-141); `LeaderCard` inline component (lines 145-178); `DepartmentCard` 129-line inline component (lines 182-310) with own `useQuery`; `ConfigModal` 100-line inline component (lines 314-413) with own `useState`, `useEffect`, `useMutation`, and raw `fetch('/api/models')` at line 326; `icon: any` type violations at lines 22 and 146; 5 hardcoded styling violations (rgba borders/shadows at lines 130, 160, 204, 477, 503)

## What To Do

### Step 1: Extract department configuration

1. **DEPT_CONFIG** (lines 19-76, ~58 lines) -> `src/config/departmentConfig.ts`
   - `const DEPT_CONFIG: Record<string, DeptConfig>` with 6 entries: `product`, `design`, `engineering`, `qa`, `ops`, `marketing`
   - Each entry: `{ icon, colour, colourHex, bg, iconBg, glow, agentName, agentRole, capabilities: string[] }`
   - Move `interface DeptConfig` (lines 21-31) to the same file
   - Fix `icon: any` at line 22 -> `icon: React.ComponentType<{ className?: string }>`
   - Import icons: `Crown`, `Palette`, `Code`, `TestTube2`, `Server`, `Megaphone` from `lucide-react`
   - Export both `DEPT_CONFIG` and `DeptConfig`

### Step 2: Replace duplicate Toggle with shared ToggleSwitch

2. **Toggle** (lines 80-92, ~13 lines) -> Delete and use `ToggleSwitch` from `@/components/ui/ToggleSwitch`
   - This is functionally identical to `ToggleSwitch` in `DevOps.tsx` (lines 145-173)
   - After R26 extracts `ToggleSwitch` to `@/components/ui/ToggleSwitch.tsx`, import it here
   - If R26 is not done first, extract `Toggle` to `@/components/ui/ToggleSwitch.tsx` yourself and update both files
   - Verify prop interface matches: `{ checked, onChange, label?, disabled? }`

### Step 3: Extract ModelSelector

3. **ModelSelector** (lines 96-123, ~28 lines) -> `src/components/ui/ModelSelector.tsx`
   - Props: `{ models: { id: string; name: string }[]; value: string | null; onChange: (value: string) => void; loading?: boolean; label?: string }`
   - Renders: styled `<select>` dropdown with model options
   - Uses `cn` from `@/lib/utils`
   - Generic enough for reuse in `StageSettingsDialog` and other model selection contexts

### Step 4: Extract LeaderCard

4. **LeaderCard** (lines 145-178, ~34 lines) -> `src/components/org/LeaderCard.tsx`
   - Props: `{ icon: React.ComponentType<{ className?: string }>; name: string; role: string; colour: string; glow: string }`
   - Fix `icon: any` at line 146 -> `icon: React.ComponentType<{ className?: string }>`
   - Renders: card with icon, name, role, coloured glow effect
   - Used twice in `OrgChart`: once for CEO card, once for Dex card
   - Uses `cn` from `@/lib/utils`

### Step 5: Extract DepartmentCard

5. **DepartmentCard** (lines 182-310, ~129 lines) -> `src/components/org/DepartmentCard.tsx`
   - Props: `{ dept: Department; config: DeptConfig; onConfigure: (dept: Department) => void }`
   - Has own `useQuery` (lines 188-192): `queryKey: ['department', dept.id], queryFn: () => getDepartment(dept.id), staleTime: 30000`
   - Renders: department card with agent avatar, capabilities list, session status, auto-assign toggle, configure button
   - Uses `ToggleSwitch` (from shared `@/components/ui/ToggleSwitch`)
   - Import `DeptConfig` from `@/config/departmentConfig`
   - Import `getDepartment` from `@/services/DepartmentService`
   - Contains hardcoded border styles at lines 204 — after R16, use `tokens.colors.accent.cyan` with alpha

### Step 6: Extract decorative components

6. **VLine** (lines 127-133, ~7 lines) and **Dot** (lines 135-141, ~7 lines) -> co-locate in `src/components/org/OrgChartDecorations.tsx`
   - `VLine`: renders a vertical dashed line connector between org chart levels
   - `Dot`: renders a small decorative dot at connection points
   - Both are pure presentational, no props beyond className
   - Contains hardcoded rgba border at line 130 — after R16, derive from `tokens.colors.accent.cyan`

### Step 7: Extract ConfigModal

7. **ConfigModal** (lines 314-413, ~100 lines) -> `src/components/org/ConfigModal.tsx`
   - Props: `{ dept: Department; config: DeptConfig; onClose: () => void }`
   - Internal state:
     - `models` (line 323): `useState<{ id: string; name: string }[]>([])`
     - `modelsLoading` (line 324): `useState(true)`
     - `form` (line 339): `useState<DepartmentUpdates>({ ... })`
     - `saveError` (line 345): `useState<string | null>(null)`
   - Has `useQueryClient` (line 318) for invalidation
   - Has `useMutation` (lines 347-356): `mutationFn: updateDepartment`, invalidates `['departments']` and `['department', dept.id]`
   - Has `useEffect` (lines 325-337): raw `fetch('/api/models')` to populate model dropdown
     - Replace with `listModels()` from `@/services/ModelService` (already exists)
     - Or better: use `useQuery` with `queryKey: ['models'], queryFn: listModels` for caching
   - Renders: modal with department name, agent settings form (agent name, role, capabilities), model selector, auto-assign toggle, save button
   - Uses `ModelSelector` (from step 3) for model dropdown
   - Uses `ToggleSwitch` (from shared `@/components/ui/ToggleSwitch`)
   - Import `DeptConfig` from `@/config/departmentConfig`
   - Import `updateDepartment` from `@/services/DepartmentService`
   - Import type `DepartmentUpdates` from `@/services/DepartmentService`
   - Contains hardcoded box-shadow at line 160 — after R16, use `tokens.shadow.elevated`

### Step 8: Simplify the main OrgChart component

8. After all extractions, `OrgChart.tsx` should contain:
    - Imports for all extracted components and config
    - The main `OrgChart` component (lines 417-531, ~115 lines) with:
      - State: `configDept` (line 418): `useState<Department | null>(null)`
      - `useQuery` (lines 420-424): `queryKey: ['departments'], queryFn: listDepartments, refetchInterval: 60000`
      - Layout: org chart tree structure with leader cards at top, department cards in grid, connection lines
      - Conditional rendering of `ConfigModal` when `configDept` is set
    - Contains hardcoded border/maxWidth styles at lines 476-477, 503-504 — after R16, tokenize
    - Estimated ~120-140 lines after extraction (the main layout logic is inherently visual)

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/config/departmentConfig.ts` | `DEPT_CONFIG` constant + `DeptConfig` interface | ~65 |
| `src/components/ui/ModelSelector.tsx` | Reusable model dropdown selector | ~30 |
| `src/components/org/LeaderCard.tsx` | CEO/Dex leader card with icon and glow | ~40 |
| `src/components/org/DepartmentCard.tsx` | Department card with agent info, capabilities, toggle | ~135 |
| `src/components/org/OrgChartDecorations.tsx` | `VLine` and `Dot` connection decorations | ~20 |
| `src/components/org/ConfigModal.tsx` | Department configuration modal with form and model selector | ~110 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/OrgChart.tsx` | Remove ~400 lines of extracted code; add imports; reduce to ~130 lines |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Org chart page loads with department grid
- [ ] CEO and Dex leader cards render at top with correct icons and glow
- [ ] Department cards show: agent name, role, capabilities, session count
- [ ] Department cards show auto-assign toggle that persists changes
- [ ] Connection lines (VLine, Dot) render between leader cards and department grid
- [ ] Clicking "Configure" on a department opens ConfigModal
- [ ] ConfigModal: model dropdown loads available models
- [ ] ConfigModal: editing agent name, role, capabilities works
- [ ] ConfigModal: save button triggers mutation and closes modal
- [ ] ConfigModal: save error displays error message
- [ ] Auto-refresh at 60s interval continues working for department list
- [ ] Loading skeleton renders correctly while data loads

## Notes
- **R16 (design tokens)** is a soft dependency — `OrgChart.tsx` has 5 hardcoded styling violations (rgba borders at lines 130, 204, 477, 503-504; box-shadow at line 160) that should use tokens. These can be fixed independently but are easier to address after R16 adds the missing tokens.
- **R26 (DevOps split)** should ideally be done first since it extracts `ToggleSwitch` to `@/components/ui/ToggleSwitch.tsx`. If R26 is done first, this refactor simply imports the shared component. If R27 is done first, create `ToggleSwitch.tsx` here and R26 will import it.
- The `ConfigModal` at line 326 uses raw `fetch('/api/models')` inside a `useEffect`. The `listModels()` function already exists in `@/services/ModelService` — replace the raw fetch with a `useQuery` call using `listModels` for proper caching and loading states.
- The `icon: any` type in `DeptConfig` (line 22) and `LeaderCard` props (line 146) should be typed as `React.ComponentType<{ className?: string }>` since all icons are lucide-react components that accept a `className` prop.
- `DepartmentCard` has its own `useQuery` for `getDepartment(dept.id)` with 30s stale time. This is fine for the extraction — the query stays with the card component.
