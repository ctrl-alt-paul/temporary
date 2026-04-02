# Project Studio Refactor Tracker

## Status Key
- ⬜ Not started
- 🔵 In progress
- ✅ Complete

---

## ⚠️ Standing Rules — Apply to ALL Refactor Docs

Every agent executing any R## doc must also follow these rules:

1. **Read `CODING_STANDARDS.md` before starting.** It is the authority on file size, tokens, types, and structure.
2. **Add comments on all new/modified files:**
   - **Module header** (top of file): 1-2 line comment — what the file does + where it fits in the system
   - **JSDoc on all exported functions**: params, return type, brief purpose
   - **"Why" comments** on non-obvious decisions, workarounds, or architectural choices
3. **No noise comments.** Don't restate what TypeScript types or obvious code already says.
4. **Delete commented-out code.** Git has history.
5. **All tests must pass** after every refactor doc is complete (`npm test` + `npm run build`).

---

## Phase 1 — Quick Wins (independent, small effort)

| # | Doc | Target | Effort | Status | Notes |
|---|-----|--------|--------|--------|-------|
| 1 | [R01-types-cleanup.md](R01-types-cleanup.md) | `types/index.ts` + 11 inline type definitions | S | ⬜ | Extend Task/Project types to eliminate ~20 `as any` casts; move inline interfaces to `types/` |
| 2 | [R02-api-client.md](R02-api-client.md) | 7 service files + `services/index.ts` | S | ⬜ | Extract shared `fetchJson` helper; update services barrel export |
| 3 | [R03-format-dedup.md](R03-format-dedup.md) | 8 files with duplicate formatters | S | ⬜ | Delete 5 `formatTokens` copies + 3 `formatDuration` copies; import canonical versions |
| 4 | [R04-shared-tool-call-block.md](R04-shared-tool-call-block.md) | Chat.tsx, SessionViewerDialog.tsx, CliSessionDialog.tsx | S | ⬜ | Unify 3 copies of expandable tool-call display into shared component |
| 5 | [R05-shared-assistant-markdown.md](R05-shared-assistant-markdown.md) | 7+ files with duplicated markdown styling | S | ⬜ | Extract `<AssistantMarkdown>` component wrapping class string + render function |
| 6 | [R06-shared-status-badge.md](R06-shared-status-badge.md) | Sessions, Dashboard, Chat, Projects, ProjectDetail | S | ⬜ | Replace 5+ inline status-to-badge-variant mappings |
| 7 | [R07-pin-to-canvas-menu.md](R07-pin-to-canvas-menu.md) | ProjectChat.tsx, IdeasLab.tsx | S | ⬜ | Deduplicate identical `PinToCanvasMenu` component |
| 8 | [R08-service-layer-gaps.md](R08-service-layer-gaps.md) | TaskService, ProjectChatService, ChatService | S | ⬜ | Add missing service methods + `useChatDraft` hook to replace raw fetch calls |
| 9 | [R09-small-shared-abstractions.md](R09-small-shared-abstractions.md) | 2 hooks + 4 dialog files | S | ⬜ | Extract `useAutoScroll` hook + `FormDialog` wrapper |
| 10 | [R10-catch-error-unknown.md](R10-catch-error-unknown.md) | 14 service + 10 component catch blocks | S | ⬜ | Replace `catch (error: any)` with `catch (error: unknown)` across frontend |
| 11 | [R11-backend-dedup-constants.md](R11-backend-dedup-constants.md) | 5 services (logAudit) + 5 files (constants) | S | ⬜ | Extract shared `logAudit`; consolidate `VALID_SECTIONS` and `VALID_ENGINES` |
| 12 | [R12-backend-small-cleanups.md](R12-backend-small-cleanups.md) | gateService.js, projectChatExtractor.js, dataLayer.js, data/ | S | ⬜ | DRY gateService branch merge; remove deprecated prompt; remove unused db; rename dataLayer |
| 13 | [R13-backend-taskservice-routing.md](R13-backend-taskservice-routing.md) | 5 services bypassing taskService | M | ⬜ | Route all task creation/transitions through `taskService` |

## Phase 2 — Shared Components & Utilities

| # | Doc | Target | Effort | Status | Notes |
|---|-----|--------|--------|--------|-------|
| 14 | [R14-modal-xl-variant.md](R14-modal-xl-variant.md) | Modal.tsx + 3 dialog files | M | ⬜ | Extend `<Modal>` with `size="xl"` / `size="fullscreen"` variant |
| 15 | [R15-error-empty-skeleton.md](R15-error-empty-skeleton.md) | 8+ page files | M | ⬜ | Create `ErrorCard`, `EmptyState`, `ListSkeleton` shared components |
| 16 | [R16-design-tokens.md](R16-design-tokens.md) | tokens.ts + 37 hardcoded-style violations | S | ⬜ | Add `shadow`, `fontSize`, `glow.text*`, bright colour tokens; tokenize violations |
| 17 | [R17-datetime-consolidation.md](R17-datetime-consolidation.md) | 3 competing systems + 10+ raw calls | M | ⬜ | Consolidate into `dateTimeFormat.ts`; delete local copies; replace raw `toLocaleDateString()` |
| 18 | [R18-backend-sse-utility.md](R18-backend-sse-utility.md) | index.js SSE + taskRunnerService SSE | S | ⬜ | Extract shared SSE setup + client management to `utils/sse.js` |
| 19 | [R19-backend-canvas-unification.md](R19-backend-canvas-unification.md) | ideasService.js + projectChatService.js | M | ⬜ | Unify duplicated canvas CRUD operations into shared module |

## Phase 3 — Major File Splits

| # | Doc | Target | Effort | Status | Notes |
|---|-----|--------|--------|--------|-------|
| 20 | [R20-split-project-detail.md](R20-split-project-detail.md) | `pages/ProjectDetail.tsx` (2261 lines) | L | ⬜ | Extract 17 inline sub-components + config constants into ~15 files |
| 21 | [R21-split-chat.md](R21-split-chat.md) | `pages/Chat.tsx` (2013 lines) | L | ⬜ | Extract 7 sub-components; group 28 useState; unify duplicated mobile/desktop |
| 22 | [R22-split-project-chat.md](R22-split-project-chat.md) | `pages/ProjectChat.tsx` (1330 lines) | L | ⬜ | Extract 5 sub-components + `useProjectChatStream` hook; unify mobile/desktop |
| 23 | [R23-split-ideas-lab.md](R23-split-ideas-lab.md) | `pages/IdeasLab.tsx` (808 lines) | M | ⬜ | Extract utilities, gateway handler to hook, canvas extraction to service |
| 24 | [R24-split-stage-settings.md](R24-split-stage-settings.md) | `components/project/StageSettingsDialog.tsx` (750 lines) | M | ⬜ | Decompose into tab panels + form sections |
| 25 | [R25-split-dashboard.md](R25-split-dashboard.md) | `pages/Dashboard.tsx` (646 lines) | M | ⬜ | Extract CEODashboard, SystemDashboard, StatCard, LogEntryRow + helpers |
| 26 | [R26-split-devops.md](R26-split-devops.md) | `pages/DevOps.tsx` (629 lines) | M | ⬜ | Extract types, service, inline components (StageBadge, StateIndicator, ToggleSwitch) |
| 27 | [R27-split-org-chart.md](R27-split-org-chart.md) | `pages/OrgChart.tsx` (531 lines) | M | ⬜ | Extract DepartmentCard, LeaderCard, ConfigModal, Toggle, DEPT_CONFIG |
| 28 | [R28-split-frontend-medium.md](R28-split-frontend-medium.md) | 8 yellow-circle frontend files (400–580 lines) | M | ⬜ | GatewayService, ProjectService(FE), usePipelineRunner, ProjectChatCanvas, CliSessionDialog, Memory, ProjectReport, CanvasPanel |
| 29 | [R29-split-backend-index.md](R29-split-backend-index.md) | `server/index.js` (2449 lines) | L | ⬜ | Split 159 routes into ~25 route files; extract 13 helper functions; add lightweight router |
| 30 | [R30-split-backend-task-runner.md](R30-split-backend-task-runner.md) | `server/services/taskRunnerService.js` (2103 lines) | L | ⬜ | Extract SSE, pipeline orchestration, CLI task runners; unify post-task-completion flow |
| 31 | [R31-split-backend-project-service.md](R31-split-backend-project-service.md) | `server/services/projectService.js` (1458 lines) | L | ⬜ | Extract git ops, file browser, INDEX gen, analytics, dashboard aggregation |
| 32 | [R32-split-backend-orchestrator.md](R32-split-backend-orchestrator.md) | `server/services/orchestratorService.js` (1442 lines) | L | ⬜ | Extract prompt builders, task plan creation, cost calc, deliverable review |
| 33 | [R33-split-backend-cli-engine.md](R33-split-backend-cli-engine.md) | `server/services/cliEngineService.js` (1151 lines) | M | ⬜ | Extract model registry, git utils, test runner, transcript mgmt |
| 34 | [R34-split-backend-project-chat-svc.md](R34-split-backend-project-chat-svc.md) | `server/services/projectChatService.js` (1080 lines) | M | ⬜ | Extract prompt builder, brief versioning, code analysis, applyCanvasItems |

## Phase 4 — Structural Reorganisation

| # | Doc | Target | Effort | Status | Notes |
|---|-----|--------|--------|--------|-------|
| 35 | [R35-frontend-utility-consolidation.md](R35-frontend-utility-consolidation.md) | `lib/`, `ui/`, `infra/`, `shared/` | M | ⬜ | Merge 4 overlapping utility directories into single `lib/` tree |
| 36 | [R36-frontend-feature-folders.md](R36-frontend-feature-folders.md) | `pages/` + `components/` → `features/` | L | ⬜ | Migrate to feature-based folder organisation |
| 37 | [R37-backend-repository-layer.md](R37-backend-repository-layer.md) | ~286 raw SQL queries across 19 files | L | ⬜ | Create ~11 repository modules; consolidate duplicated queries |
| 38 | [R38-backend-error-handling.md](R38-backend-error-handling.md) | All backend services + index.js | M | ⬜ | Custom error classes; global error handler; standardise HTTP status codes |
| 39 | [R39-backend-engine-abstraction.md](R39-backend-engine-abstraction.md) | cliEngineService.js + orchestratorService.js prompts | M | ⬜ | Engine interface for Claude Code/Cursor; extract prompt builders to `prompts/` dir |

---

## Dependency Graph (critical path only)

```
Phase 1 (all independent)
  R01 (types) ──────────────┐
  R04 (ToolCallBlock) ──────┤
  R05 (AssistantMarkdown) ──┼──→ Phase 3 frontend splits (R20-R28)
  R07 (PinToCanvasMenu) ────┤
  R08 (service gaps) ───────┘
  R11 (backend constants) ──┬──→ Phase 3 backend splits (R29-R34)
  R13 (taskService routing) ┘

Phase 2
  R14 (Modal XL) ───────────→ R28 (medium file splits — CliSessionDialog)
  R18 (SSE utility) ────────→ R30 (taskRunnerService split)
  R19 (canvas unification) ─→ R34 (projectChatService split)

Phase 3
  R29 (index.js split) ─────→ R30, R31, R32, R33, R34 (reduces merge conflicts)
  R30 (taskRunner split) ───→ R32 (orchestrator — resolve bidirectional dep)

Phase 4 (all depend on Phase 3 completion)
  R35 (utility dirs) ───────→ R36 (feature folders)
  R29-R34 ──────────────────→ R37 (repository layer)
  R29 + R37 ────────────────→ R38 (error handling)
  R32 + R33 ────────────────→ R39 (engine abstraction)
```

## Execution Notes

- **Phase 1 items are all independent** — can be done in any order or in parallel
- **Phase 2 items are mostly independent** of each other but should follow Phase 1
- **Phase 3 frontend splits** depend on Phase 1 shared component extractions being done first
- **Phase 3 backend splits** should start with R29 (index.js) to reduce merge conflicts
- **Phase 4** should only begin after Phase 3 is complete — these are structural moves that touch many files
- **Standing rules above apply to every doc** — module headers, JSDoc, "why" comments on all new/modified files
