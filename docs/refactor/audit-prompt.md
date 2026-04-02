# Project Studio Frontend Audit — Phase 0

You are auditing the Project Studio frontend codebase (`src/`) for code quality, maintainability, and adherence to coding standards.

**This is a READ-ONLY audit. Do NOT modify any source files.**

## Output

Write ALL output to: `docs/refactor/audit-report.md`

Structure the report exactly as follows:

---

## 1. File Size Violations

For EVERY `.ts` and `.tsx` file in `src/`, list:
- File path (relative to `src/`)
- Line count
- Flag: 🔴 over 700 (hard cap), 🟡 over 400 (over target), ✅ under 400

Sort descending by line count.

## 2. Hardcoded Styling Violations

For every file, find and list:
- Hardcoded hex colours (`#xxx`, `#xxxxxx`, `#xxxxxxxx`)
- Hardcoded `rgb()` / `rgba()` values
- Hardcoded pixel values used for spacing/sizing (e.g. `padding: '16px'`, `gap: 12`, `margin: '24px'`)
- Hardcoded border-radius, box-shadow, font-size values
- Note: `tokens.ts` exists at `src/theme/tokens.ts` — check what it exports and whether files are actually importing from it

Format: table with columns: File | Line | Violation | Current Value | Suggested Token

## 3. Type Safety Violations

Find and list every instance of:
- `: any` usage
- `as any` casts
- Untyped function parameters
- Inline type definitions that should be in `src/types/`

Format: table with columns: File | Line | Violation | Context

## 4. Component Architecture Violations

For each component/page file, check and report:
- **Business logic in JSX** — API calls, data transformation, complex conditionals inside render
- **Raw API calls** — fetch/axios calls not going through a service
- **Inline dialogs/modals** — dialog components defined inside their parent rather than as separate files
- **Prop drilling** — props passed 3+ levels deep
- **Mixed responsibilities** — file doing multiple unrelated things

Format: table with columns: File | Violation Type | Description | Extraction Recommendation

## 5. Duplicate Patterns

This is critical. Scan the entire codebase and identify:
- **Duplicate UI patterns** — similar loading states, error states, empty states, card layouts, list layouts
- **Duplicate styling blocks** — same Tailwind class combinations repeated across files
- **Duplicate logic** — same data fetching patterns, same filtering/sorting, same formatting
- **Duplicate dialog/modal patterns** — similar overlay/backdrop/close patterns
- **Duplicate button/action patterns** — same icon+label+handler combos

For each duplicate pattern:
- List ALL files where it appears
- Show a representative code snippet
- Recommend the shared component/hook/utility to extract

## 6. Missing Abstractions

Identify what SHOULD exist but doesn't:
- Shared components that would reduce duplication (e.g. `ConfirmDialog`, `LoadingState`, `EmptyState`, `StatusBadge`, `DataTable`)
- Shared hooks that would reduce duplication (e.g. `useConfirmDialog`, `usePagination`, `useFilterSort`)
- Service layer gaps — any raw API calls not going through services

## 7. Folder Structure Assessment

Current structure vs recommended feature-based structure. Propose the ideal folder reorganisation.

## 8. Priority-Ordered Refactor List

Combine all findings into a single priority-ordered list:
1. **Critical** — hard cap violations, files that are actively painful to work in
2. **High** — duplicate patterns causing maintenance burden, missing shared components
3. **Medium** — hardcoded values, type safety issues, moderate-size files
4. **Low** — minor cleanups, nice-to-haves

For each item: estimated effort (S/M/L), dependencies on other refactors, and whether it can be done independently.

---

## Rules
- Be thorough. Check EVERY file in `src/`.
- Be specific. Line numbers, actual code snippets, concrete recommendations.
- Don't be vague — "this file is too big" is useless. "Lines 45-180 are a TaskCard sub-component that should be extracted to `components/project/TaskCard.tsx`" is useful.
- When identifying duplicates, show the actual repeated code/pattern from multiple files.
- The report will be used to generate per-file refactor docs, so precision matters.
