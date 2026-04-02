# Generate Per-File Refactor Docs

You have two audit reports:
- `docs/refactor/audit-report.md` (frontend)
- `docs/refactor/backend-audit-report.md` (backend)

Your job is to generate:

1. **`docs/refactor/README.md`** — master tracker
2. **Individual refactor docs** — one per file or logical group

## README.md Structure

The master tracker must contain:

```markdown
# Project Studio Refactor Tracker

## Status Key
- ⬜ Not started
- 🔵 In progress  
- ✅ Complete

## Phase 1 — Quick Wins (independent, small effort)
| # | Doc | Target | Effort | Status | Notes |
|---|-----|--------|--------|--------|-------|
| 1 | [R01-types-cleanup.md](R01-types-cleanup.md) | types/index.ts + scattered | S | ⬜ | ... |
...

## Phase 2 — Shared Components & Utilities
...

## Phase 3 — Major File Splits
...

## Phase 4 — Structural Reorganisation
...
```

Number docs sequentially: `R01-`, `R02-`, etc. Group by phase.

## Individual Refactor Doc Structure

Each doc must follow this exact template:

```markdown
# R{XX}: {Title}

**Phase:** {1|2|3|4}
**Effort:** {S|M|L}
**Risk:** {Low|Medium|High}
**Dependencies:** {None | list of R## docs that must be done first}
**Blocked by:** {None | list}
**Unblocks:** {list of R## docs this enables}

## Current State
- File(s): {paths with line counts}
- Violations: {summary from audit}

## What To Do

{Precise, numbered steps. Every step must be concrete — exact function names, line ranges, new file paths, what moves where.}

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|

## Files Modified
| File | Change |
|------|--------|

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] {feature-specific checks}

## Notes
{Anything the implementer needs to know — gotchas, edge cases, things to watch for}
```

## Grouping Rules

- **One doc per major file split** (e.g., ProjectDetail.tsx gets its own doc)
- **Group small related items** (e.g., all `formatTokens`/`formatDuration` dedup into one doc)
- **Cross-cutting concerns get their own doc** (e.g., "error handling standardisation", "design token gaps")
- **Backend route split is one doc** (it's one task even though it touches many files)
- **Each doc must be independently executable** — an agent with only that doc and the codebase should be able to complete it

## What To Generate

From the frontend audit:
- Phase 1 quick wins: type cleanup, apiClient extraction, format dedup, shared ToolCallBlock, shared AssistantMarkdown, shared StatusBadge, PinToCanvasMenu dedup, useChatDraft hook, TaskService methods, ProjectChatService methods, useAutoScroll hook, FormDialog, catch-error-unknown, inline types to types/, services barrel
- Phase 2 shared components: Modal XL variant, ErrorCard + EmptyState, token gaps + tokenise hardcoded values, date/time consolidation, ListSkeleton
- Phase 3 major splits: ProjectDetail.tsx, Chat.tsx, ProjectChat.tsx, IdeasLab.tsx, StageSettingsDialog.tsx, Dashboard.tsx, DevOps.tsx, OrgChart.tsx, GatewayService.ts, ProjectService.ts (frontend), usePipelineRunner.ts, ProjectChatCanvas.tsx, CliSessionDialog.tsx, Memory.tsx, ProjectReport.tsx, CanvasPanel.tsx
- Phase 4 structural: consolidate utility dirs, feature-based folder migration

From the backend audit:
- Phase 1 quick wins: logAudit dedup, VALID_SECTIONS/VALID_ENGINES consolidation, gateService DRY, remove deprecated prompt, remove unused db file, rename dataLayer, route through taskService
- Phase 2: SSE utility, canvas CRUD unification, prompt builders extraction
- Phase 3 major splits: index.js route split, taskRunnerService.js, projectService.js (backend), orchestratorService.js, cliEngineService.js, projectChatService.js, validationService.js
- Phase 4: repository/data-access layer, custom error classes, error handling standardisation, engine abstraction

**Combine frontend and backend items into a single unified numbering and phasing.** Items that are truly independent of each other can be in the same phase. Items with dependencies must be ordered correctly.

## Rules
- Be precise. Line numbers, function names, file paths — all from the audit reports.
- Every step must be actionable by a coding agent with zero additional context.
- Don't be vague. "Refactor this file" is useless. "Extract lines 450-620 (the `runCliEngineeringTask` function) into `server/services/cliTaskRunner.js`, update imports in taskRunnerService.js and orchestratorService.js" is useful.
- Cross-reference between docs using R## numbers.
- Ensure the dependency graph has no cycles.
- Total doc count should be 30-45 docs (combine small items, don't over-split).
