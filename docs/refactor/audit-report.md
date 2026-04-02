# Project Studio Frontend Audit Report

**Generated:** 2026-04-02
**Scope:** All `.ts` and `.tsx` files in `src/`
**Mode:** Read-only audit

---

## 1. File Size Violations

| File (relative to `src/`) | Lines | Flag |
|---|---|---|
| pages/ProjectDetail.tsx | 2261 | :red_circle: |
| pages/Chat.tsx | 2013 | :red_circle: |
| pages/ProjectChat.tsx | 1330 | :red_circle: |
| pages/IdeasLab.tsx | 808 | :red_circle: |
| components/project/StageSettingsDialog.tsx | 750 | :red_circle: |
| pages/Dashboard.tsx | 646 | :yellow_circle: |
| pages/DevOps.tsx | 629 | :yellow_circle: |
| components/project/ProjectChatCanvas.tsx | 580 | :yellow_circle: |
| pages/OrgChart.tsx | 531 | :yellow_circle: |
| services/GatewayService.ts | 500 | :yellow_circle: |
| services/ProjectService.ts | 496 | :yellow_circle: |
| hooks/usePipelineRunner.ts | 488 | :yellow_circle: |
| services/ProjectChatService.ts | 467 | :yellow_circle: |
| components/project/CliSessionDialog.tsx | 454 | :yellow_circle: |
| pages/Memory.tsx | 447 | :yellow_circle: |
| components/project/ProjectReport.tsx | 439 | :yellow_circle: |
| components/ideas/CanvasPanel.tsx | 424 | :yellow_circle: |
| components/project/SessionViewerDialog.tsx | 380 | :white_check_mark: |
| pages/Tasks.tsx | 371 | :white_check_mark: |
| components/project/PipelineLogDialog.tsx | 345 | :white_check_mark: |
| components/project/ImportProjectModal.tsx | 339 | :white_check_mark: |
| services/ChatService.ts | 326 | :white_check_mark: |
| components/project/ApplyReviewDialog.tsx | 316 | :white_check_mark: |
| components/cli/CommandExplorer.tsx | 316 | :white_check_mark: |
| pages/Analytics.tsx | 309 | :white_check_mark: |
| pages/Credits.tsx | 290 | :white_check_mark: |
| components/project/FileExplorerDialog.tsx | 285 | :white_check_mark: |
| hooks/useVoiceInput.ts | 267 | :white_check_mark: |
| pages/Projects.tsx | 240 | :white_check_mark: |
| components/project/ProjectInfoTab.tsx | 239 | :white_check_mark: |
| components/ideas/IdeasList.tsx | 227 | :white_check_mark: |
| services/IdeasService.ts | 224 | :white_check_mark: |
| pages/Prompts.tsx | 224 | :white_check_mark: |
| pages/Settings.tsx | 214 | :white_check_mark: |
| pages/Sessions.tsx | 207 | :white_check_mark: |
| components/project/GitHubSection.tsx | 202 | :white_check_mark: |
| components/cli/TerminalPanel.tsx | 202 | :white_check_mark: |
| services/OrchestratorService.ts | 199 | :white_check_mark: |
| components/cli/commandData.ts | 194 | :white_check_mark: |
| types/index.ts | 181 | :white_check_mark: |
| components/cli/LogsPanel.tsx | 174 | :white_check_mark: |
| components/chat/ChatInputBar.tsx | 171 | :white_check_mark: |
| components/StatusBar/StatusBar.tsx | 164 | :white_check_mark: |
| components/StatusBar/StatusBarCards.tsx | 152 | :white_check_mark: |
| services/ImpactService.ts | 141 | :white_check_mark: |
| services/SessionService.ts | 137 | :white_check_mark: |
| services/TaskService.ts | 128 | :white_check_mark: |
| pages/Activity.tsx | 127 | :white_check_mark: |
| services/LogService.ts | 121 | :white_check_mark: |
| components/layout/Sidebar.tsx | 117 | :white_check_mark: |
| components/layout/MobileAppBar.tsx | 116 | :white_check_mark: |
| ui/format.ts | 111 | :white_check_mark: |
| services/deviceIdentity.ts | 111 | :white_check_mark: |
| infra/format-time/format-duration.ts | 107 | :white_check_mark: |
| infra/format-time/format-relative.ts | 105 | :white_check_mark: |
| components/ui/Tabs.tsx | 102 | :white_check_mark: |
| components/ui/Card.tsx | 99 | :white_check_mark: |
| shared/text/reasoning-tags.ts | 97 | :white_check_mark: |
| infra/format-time/format-datetime.ts | 93 | :white_check_mark: |
| services/MemoryService.ts | 92 | :white_check_mark: |
| services/DepartmentService.ts | 90 | :white_check_mark: |
| theme/tokens.ts | 86 | :white_check_mark: |
| components/StatusBar/utils.ts | 84 | :white_check_mark: |
| services/AgentService.ts | 80 | :white_check_mark: |
| hooks/useVoiceTTS.ts | 80 | :white_check_mark: |
| App.tsx | 79 | :white_check_mark: |
| components/EditSessionLabelDialog.tsx | 74 | :white_check_mark: |
| pages/CliTerminal.tsx | 69 | :white_check_mark: |
| components/ui/Badge.tsx | 68 | :white_check_mark: |
| types/credits.ts | 67 | :white_check_mark: |
| components/StatusBar/useStatusData.ts | 64 | :white_check_mark: |
| components/ui/Modal.tsx | 59 | :white_check_mark: |
| services/dateTimeFormat.ts | 58 | :white_check_mark: |
| components/NewSessionDialog.tsx | 57 | :white_check_mark: |
| components/ui/Button.tsx | 56 | :white_check_mark: |
| shared/text/assistant-visible-text.ts | 51 | :white_check_mark: |
| components/ErrorBoundary.tsx | 51 | :white_check_mark: |
| services/ModelService.ts | 44 | :white_check_mark: |
| components/ui/Skeleton.tsx | 44 | :white_check_mark: |
| services/PromptsService.ts | 42 | :white_check_mark: |
| components/UsagePill.tsx | 42 | :white_check_mark: |
| components/cli/types.ts | 40 | :white_check_mark: |
| components/ui/Input.tsx | 39 | :white_check_mark: |
| components/layout/PageContainer.tsx | 39 | :white_check_mark: |
| shared/text/code-regions.ts | 36 | :white_check_mark: |
| main.tsx | 35 | :white_check_mark: |
| services/PairingService.ts | 32 | :white_check_mark: |
| hooks/useCreditsStatus.ts | 32 | :white_check_mark: |
| services/CronService.ts | 30 | :white_check_mark: |
| services/AppStateService.ts | 28 | :white_check_mark: |
| components/StatusBar/MiniProviderCard.tsx | 28 | :white_check_mark: |
| hooks/useMediaQuery.ts | 26 | :white_check_mark: |
| components/StatusBar/StatusChip.tsx | 25 | :white_check_mark: |
| ui/markdown.ts | 20 | :white_check_mark: |
| hooks/useGatewayStatus.ts | 15 | :white_check_mark: |
| pages/index.ts | 13 | :white_check_mark: |
| services/index.ts | 12 | :white_check_mark: |
| components/ui/index.ts | 7 | :white_check_mark: |
| lib/utils.ts | 6 | :white_check_mark: |
| components/layout/index.ts | 3 | :white_check_mark: |
| vite-env.d.ts | 2 | :white_check_mark: |
| components/StatusBar/index.ts | 1 | :white_check_mark: |

**Summary:** 5 files :red_circle: over 700 lines, 12 files :yellow_circle: over 400 lines, 78 files :white_check_mark: under 400 lines.

---

## 2. Hardcoded Styling Violations

### Token file: `src/theme/tokens.ts`

Exports `tokens` with: `colors` (bg, text, accent, border), `glow` (cyan, green, red, amber, blue), `spacing` (xs through 3xl), `borderRadius` (sm, md, lg, xl, full). Many files do **not** import from it.

### Violations

| File | Line | Violation | Current Value | Suggested Token |
|------|------|-----------|---------------|-----------------|
| components/cli/TerminalPanel.tsx | 12 | Hardcoded hex | `'#0a0a0f'` (background) | `tokens.colors.bg.primary` |
| components/cli/TerminalPanel.tsx | 13 | Hardcoded hex | `'#e8e8f0'` (foreground) | `tokens.colors.text.primary` |
| components/cli/TerminalPanel.tsx | 14 | Hardcoded hex | `'#00f0ff'` (cursor) | `tokens.colors.accent.cyan` |
| components/cli/TerminalPanel.tsx | 15 | Hardcoded hex | `'#0a0a0f'` (cursorAccent) | `tokens.colors.bg.primary` |
| components/cli/TerminalPanel.tsx | 16 | Hardcoded rgba | `'rgba(0, 240, 255, 0.2)'` (selection) | Derive from `accent.cyan` with alpha |
| components/cli/TerminalPanel.tsx | 17 | Hardcoded hex | `'#0a0a0f'` (black) | `tokens.colors.bg.primary` |
| components/cli/TerminalPanel.tsx | 18 | Hardcoded hex | `'#ff3355'` (red) | `tokens.colors.accent.red` |
| components/cli/TerminalPanel.tsx | 19 | Hardcoded hex | `'#00ff88'` (green) | `tokens.colors.accent.green` |
| components/cli/TerminalPanel.tsx | 20 | Hardcoded hex | `'#ffaa00'` (yellow) | `tokens.colors.accent.amber` |
| components/cli/TerminalPanel.tsx | 21 | Hardcoded hex | `'#4488ff'` (blue) | `tokens.colors.accent.blue` |
| components/cli/TerminalPanel.tsx | 22 | Hardcoded hex | `'#ff00e5'` (magenta) | `tokens.colors.accent.magenta` |
| components/cli/TerminalPanel.tsx | 23 | Hardcoded hex | `'#00f0ff'` (cyan) | `tokens.colors.accent.cyan` |
| components/cli/TerminalPanel.tsx | 24 | Hardcoded hex | `'#e8e8f0'` (white) | `tokens.colors.text.primary` |
| components/cli/TerminalPanel.tsx | 25 | Hardcoded hex | `'#555570'` (brightBlack) | `tokens.colors.text.tertiary` |
| components/cli/TerminalPanel.tsx | 26 | Hardcoded hex | `'#ff5577'` (brightRed) | No existing token |
| components/cli/TerminalPanel.tsx | 27 | Hardcoded hex | `'#33ffaa'` (brightGreen) | No existing token |
| components/cli/TerminalPanel.tsx | 28 | Hardcoded hex | `'#ffcc33'` (brightYellow) | No existing token |
| components/cli/TerminalPanel.tsx | 29 | Hardcoded hex | `'#66aaff'` (brightBlue) | No existing token |
| components/cli/TerminalPanel.tsx | 30 | Hardcoded hex | `'#ff33ee'` (brightMagenta) | No existing token |
| components/cli/TerminalPanel.tsx | 31 | Hardcoded hex | `'#33f5ff'` (brightCyan) | No existing token |
| components/cli/TerminalPanel.tsx | 32 | Hardcoded hex | `'#ffffff'` (brightWhite) | No existing token |
| components/cli/TerminalPanel.tsx | 53 | Hardcoded fontSize | `fontSize: 14` | Add `tokens.fontSize.mono` |
| components/ui/Card.tsx | 61 | Hardcoded box-shadow | `'0 4px 24px rgba(0, 0, 0, 0.2)'` | Add `tokens.shadow.card` |
| components/ui/Card.tsx | 63 | Hardcoded box-shadow | `'0 8px 32px rgba(0, 0, 0, 0.3)'` | Add `tokens.shadow.cardHover` |
| components/StatusBar/StatusBar.tsx | 30 | Hardcoded box-shadow rgba | `'0 0 10px rgba(0, 255, 136, 0.6)'` | `tokens.glow.green` (close but different) |
| components/StatusBar/StatusBar.tsx | 93 | Hardcoded text-shadow rgba | `'0 0 12px rgba(0, 240, 255, 0.4)'` | Add `tokens.glow.textCyan` |
| components/StatusBar/StatusBar.tsx | 135 | Hardcoded text-shadow rgba | `'0 0 12px rgba(0, 240, 255, 0.4)'` | Add `tokens.glow.textCyan` |
| pages/OrgChart.tsx | 130 | Hardcoded border rgba | `'2px dashed rgba(0, 229, 255, 0.2)'` | Derive from `accent.cyan` |
| pages/OrgChart.tsx | 160 | Hardcoded box-shadow rgba | `'0 8px 40px rgba(0,0,0,0.3)'` | Add `tokens.shadow.elevated` |
| pages/OrgChart.tsx | 204 | Hardcoded border rgba | `'2px dashed rgba(0, 229, 255, 0.2)'` | Derive from `accent.cyan` |
| pages/OrgChart.tsx | 476 | Hardcoded maxWidth | `maxWidth: '1100px'` | Layout-specific, consider token |
| pages/OrgChart.tsx | 477 | Hardcoded border rgba | `'2px dashed rgba(0, 229, 255, 0.2)'` | Derive from `accent.cyan` |
| pages/OrgChart.tsx | 503 | Hardcoded maxWidth | `maxWidth: '1100px'` | Layout-specific, consider token |
| pages/OrgChart.tsx | 504 | Hardcoded border rgba | `'2px dashed rgba(0, 229, 255, 0.2)'` | Derive from `accent.cyan` |
| pages/Analytics.tsx | 139 | Hardcoded height | `height: 48` | `tokens.spacing['2xl']` |
| pages/Credits.tsx | 26 | Hardcoded shadow in Tailwind | `shadow-[0_0_18px_rgba(0,229,255,0.18)]` | No existing token |
| pages/Memory.tsx | 427 | Hardcoded minHeight | `minHeight: '400px'` | No existing token |

**Total: 37 violations.** Highest density in `TerminalPanel.tsx` (21 violations -- xterm theme config).

### Token gaps to address

- `tokens.shadow.*` -- general-purpose elevation shadows
- `tokens.fontSize.*` -- font size scale
- `tokens.colors.accent.*.bright` -- bright terminal colour variants
- `tokens.glow.text*` -- text-shadow glow presets

---

## 3. Type Safety Violations

### `: any` Usage (62 instances)

| File | Line | Violation | Context |
|------|------|-----------|---------|
| services/ModelService.ts | 36 | `: any` | `catch (error: any)` |
| services/SessionService.ts | 75 | `: any` | `catch (error: any)` |
| services/SessionService.ts | 94 | `: any` | `catch (error: any)` |
| services/SessionService.ts | 108 | `: any` | `catch (error: any)` |
| services/SessionService.ts | 129 | `: any` | `catch (error: any)` |
| services/ProjectService.ts | 486 | `: any` | `Promise<{ task: any }>` (claimTask return) |
| services/ProjectService.ts | 490 | `: any` | `Promise<{ task: any }>` (unclaimTask return) |
| services/LogService.ts | 103 | `: any` | `catch (error: any)` |
| services/ChatService.ts | 269 | `: any` | `catch (error: any)` |
| services/ChatService.ts | 296 | `: any` | `catch (error: any)` |
| services/ChatService.ts | 318 | `: any` | `catch (error: any)` |
| services/AgentService.ts | 58 | `: any` | `catch (error: any)` |
| services/AgentService.ts | 72 | `: any` | `catch (error: any)` |
| services/CronService.ts | 8 | `: any` | `catch (error: any)` |
| services/CronService.ts | 22 | `: any` | `catch (error: any)` |
| components/cli/TerminalPanel.tsx | 81 | `: any` | `gateway.onEvent((event: any) => {` |
| pages/OrgChart.tsx | 22 | `: any` | `icon: any` in DeptConfig interface |
| pages/OrgChart.tsx | 146 | `: any` | `icon: any` in function params |
| pages/Chat.tsx | 434 | `: any` | `items.filter((i: any) => i?.id && i?.message)` |
| pages/Tasks.tsx | 40 | `: any` | `Record<string, { label: string; to: string; icon: any }[]>` |
| pages/Dashboard.tsx | 347 | `: any` | `pendingGates.map((gate: any) => (` |
| pages/Dashboard.tsx | 453 | `: any` | `icon: any; iconBg: string; value: number \| string` |
| pages/IdeasLab.tsx | 42 | `: any` | `.filter((b: any) => b.type === 'text')` |
| pages/IdeasLab.tsx | 43 | `: any` | `.map((b: any) => b.text)` |
| pages/IdeasLab.tsx | 347 | `: any` | `gateway.onEvent(async (ev: any) => {` |
| pages/IdeasLab.tsx | 466 | `: any` | `updates: any` parameter |
| pages/ProjectDetail.tsx | 216 | `: any` | `TASK_TRANSITIONS: Record<string, { ... icon: any }[]>` |
| pages/ProjectDetail.tsx | 287 | `: any` | `{ brief: any }` (BriefVersionCard props) |
| pages/ProjectDetail.tsx | 383 | `: any` | `c.risks.map((r: any, i: number)` |
| pages/ProjectDetail.tsx | 397 | `: any` | `c.decisions.map((d: any, i: number)` |
| pages/ProjectDetail.tsx | 410 | `: any` | `{ brief: any }` (BriefStageViewer props) |
| pages/ProjectDetail.tsx | 420 | `: any` | `(b: any) => ({` |
| pages/ProjectDetail.tsx | 435 | `: any` | `allBriefs.find((b: any) => b.version === activeVersion)` |
| pages/ProjectDetail.tsx | 452 | `: any` | `allBriefs.map((b: any) => (` |
| pages/ProjectDetail.tsx | 484 | `: any` | `tasks?: any[]` |
| pages/ProjectDetail.tsx | 514 | `: any` | `plan.tasks.map((t: any, i: number)` |
| pages/ProjectDetail.tsx | 878 | `: any` | `models.some((m: any) => m.group)` |
| pages/ProjectDetail.tsx | 880 | `: any` | `models.map((m: any) => <option ...>)` |
| pages/ProjectDetail.tsx | 891 | `: any` | `g.items.map((m: any) => <option ...>)` |
| pages/ProjectDetail.tsx | 982 | `: any` | `tasks: any[]; briefExists: boolean; brief?: any` |
| pages/ProjectDetail.tsx | 995 | `: any` | `.sort((a: any, b: any) => (a.sort_order ?? 999) - ...)` |
| pages/ProjectDetail.tsx | 1289 | `: any` | `.sort((a: any, b: any) => (a.sort_order ?? 999) - ...)` |
| pages/ProjectDetail.tsx | 1290 | `: any` | `sortedStageTasks.findIndex((t: any) => t.id === task.id)` |
| pages/ProjectDetail.tsx | 1291 | `: any` | `sortedStageTasks.slice(...).some((t: any) => t.status !== 'done')` |
| pages/ProjectDetail.tsx | 1357 | `: any` | `catch (e: any) { alert('Cannot claim task: ' + e.message) }` |
| pages/ProjectDetail.tsx | 1370 | `: any` | `catch (e: any) { alert(e.message) }` |
| pages/ProjectDetail.tsx | 1377 | `: any` | `catch (e: any) { alert(e.message) }` |
| pages/ProjectDetail.tsx | 1694 | `: any` | `costs.byDepartment.map((dept: any, i: number)` |
| pages/ProjectDetail.tsx | 1973 | `: any` | `project.tasks?.some((t: any) => t.status === 'queued')` |
| pages/ProjectDetail.tsx | 1989 | `: any` | `(t: any) => t.status === 'queued'` |
| pages/ProjectDetail.tsx | 2105 | `: any` | `!(project.tasks ?? []).some((t: any) => ...)` |
| pages/ProjectDetail.tsx | 2126 | `: any` | `catch (e: any) { alert(e.message) }` |
| components/project/StageSettingsDialog.tsx | 713 | `: any` | `catch (e: any) { alert(e.message) }` |
| components/project/ImportProjectModal.tsx | 66 | `: any` | `catch (err: any)` |
| components/project/ImportProjectModal.tsx | 93 | `: any` | `catch (err: any)` |
| components/project/ImportProjectModal.tsx | 106 | `: any` | `let project: any` |
| components/project/ImportProjectModal.tsx | 127 | `: any` | `catch (err: any)` |
| components/project/ProjectReport.tsx | 124 | `: any` | `analytics.stages.map((st: any) => (` |
| components/project/ProjectReport.tsx | 164 | `: any` | `analytics.engines.map((eng: any) => (` |
| components/project/ProjectReport.tsx | 397 | `: any` | `attempts.map((a: any) => {` |
| components/project/ApplyReviewDialog.tsx | 120 | `: any` | `catch (err: any)` |
| components/project/SessionViewerDialog.tsx | 251 | `: any` | `gateway.onEvent((ev: any) => {` |
| pages/ProjectChat.tsx | 455 | `: any` | `project?.tasks?.some((t: any) =>` |
| pages/ProjectChat.tsx | 742 | `: any` | `updates: any` parameter |

### `as any` Type Casts (28 instances)

| File | Line | Violation | Context |
|------|------|-----------|---------|
| services/GatewayService.ts | 479 | `as any` | `;(error as any).code = message.error?.code` |
| services/GatewayService.ts | 486 | `as any` | `handler(message as any)` |
| main.tsx | 16 | `as any` | `String((error as any)?.message ?? '')` |
| main.tsx | 20 | `as any` | `(error as any)?.status` |
| pages/IdeasLab.tsx | 39 | `as any` | `const msg = message as any` |
| pages/IdeasLab.tsx | 274 | `as any` | `Object.fromEntries(...) as any` |
| pages/IdeasLab.tsx | 298 | `as any` | `status: status as any` |
| pages/IdeasLab.tsx | 377 | `as any` | `(payload as any).message` |
| components/ideas/CanvasPanel.tsx | 165 | `as any` | `(window as any).__canvasUndoTimer` |
| components/ideas/CanvasPanel.tsx | 169 | `as any` | `(window as any).__canvasUndoTimer` |
| pages/ProjectChat.tsx | 437 | `as any` | `projectQuery.data?.project as any` |
| pages/ProjectChat.tsx | 449 | `as any` | `Object.fromEntries(...) as any` |
| components/project/ProjectChatCanvas.tsx | 421 | `as any` | `{ sort_order: u.sort_order } as any` |
| pages/ProjectDetail.tsx | 853 | `as any` | `(task as any).status_reason` |
| pages/ProjectDetail.tsx | 855 | `as any` | `(task as any).status_reason` |
| pages/ProjectDetail.tsx | 860 | `as any` | `(task as any).engine_override`, `(task as any).model_override` |
| pages/ProjectDetail.tsx | 885 | `as any` | `(m as any).group` |
| pages/ProjectDetail.tsx | 1334 | `as any` | `(task as any).started_at` |
| pages/ProjectDetail.tsx | 1396 | `as any` | `(task as any).last_session_key` |
| pages/ProjectDetail.tsx | 1407 | `as any` | `(task as any).last_attempt` |
| pages/ProjectDetail.tsx | 2112 | `as any` | `project={project as any}` |
| pages/ProjectDetail.tsx | 2158 | `as any` | `(project as any).github_repo` |
| pages/ProjectDetail.tsx | 2159 | `as any` | `(project as any).github_push_enabled` |
| pages/ProjectDetail.tsx | 2160 | `as any` | `(project as any).github_push_pending` |
| pages/ProjectDetail.tsx | 2161 | `as any` | `(project as any).slug` |
| components/project/ApplyReviewDialog.tsx | 163 | `as any` | `(result as any).briefVersion` |
| components/project/SessionViewerDialog.tsx | 253 | `as any` | `ev.payload as any` |
| components/project/StageSettingsDialog.tsx | 96 | `as any` | `data?.project as any` |

### Inline Type Definitions (should be in `src/types/`)

| File | Line | Violation | Context |
|------|------|-----------|---------|
| pages/DevOps.tsx | 14 | inline type | `interface PR { number; title; url }` |
| pages/DevOps.tsx | 20 | inline type | `interface GitStatus { branch; lastCommitHash; ... }` |
| pages/DevOps.tsx | 32 | inline type | `interface Project { id; name; slug; ... }` |
| pages/Analytics.tsx | 18 | inline type | `interface ProjectSummary { id; name; stage; status; ... }` |
| pages/Chat.tsx | 191 | inline type | `interface PendingAttachment { id; mimeType; data; name? }` |
| pages/Chat.tsx | 199 | inline type | `interface QueuedMessage { id; message; attachments? }` |
| components/project/PipelineLogDialog.tsx | 15 | inline type | `interface LogEntry { time; event; message?; ... }` (30 fields) |
| components/project/PipelineLogDialog.tsx | 46 | inline type | `interface PipelineRun { id; project_id; status; ... }` |
| components/project/CliSessionDialog.tsx | 15 | inline type | `interface CliEvent { type; subtype?; message?; ... }` |
| components/project/CliSessionDialog.tsx | 38 | inline type | `interface AttemptInfo { attempt; status; cost_usd; ... }` |
| components/project/CliSessionDialog.tsx | 87 | inline type | `interface DisplayItem { type; text?; html?; toolName?; ... }` |

### Summary

| Violation Type | Count |
|---|---|
| `: any` annotations | 62 |
| `as any` casts | 28 |
| Inline types (should be in `src/types/`) | 11 |
| **Total** | **101** |

**Worst offenders:** `ProjectDetail.tsx` (38 violations), services catch blocks (14 instances of `catch (error: any)`), `IdeasLab.tsx` (8 violations).

**Root cause for most `as any` casts in ProjectDetail.tsx:** The `Task` and `Project` types in `ProjectService.ts` are missing fields (`status_reason`, `engine_override`, `model_override`, `started_at`, `last_session_key`, `last_attempt`, `github_repo`, `github_push_enabled`, `github_push_pending`, `slug`). Adding these fields would eliminate ~20 casts.

---

## 4. Component Architecture Violations

| File | Violation Type | Description | Extraction Recommendation |
|------|---------------|-------------|--------------------------|
| pages/ProjectDetail.tsx | Inline dialog | Lines 46-76: `ConfirmDialog` component defined inline | Extract to `src/components/ui/ConfirmDialog.tsx` -- reusable generic dialog |
| pages/ProjectDetail.tsx | Inline dialog | Lines 78-114: `InputDialog` component defined inline | Extract to `src/components/ui/InputDialog.tsx` -- reusable prompt dialog |
| pages/ProjectDetail.tsx | Inline dialog | Lines 116-143: `NoticeDialog` component defined inline with variant rendering | Extract to `src/components/ui/NoticeDialog.tsx` |
| pages/ProjectDetail.tsx | Mixed responsibilities | Lines 145-223: Config constants `PROJECT_STAGES`, `STATUS_CONFIG`, `TASK_STATUS_CONFIG`, `TASK_TRANSITIONS` | Extract to `src/constants/projectStages.ts` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 159-195: `LastActivityLabel` and `ElapsedTimer` standalone timer components | Extract to `src/components/project/LastActivityLabel.tsx` and `ElapsedTimer.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 227-282: `StageBreadcrumb` navigation component (~55 lines) | Extract to `src/components/project/StageBreadcrumb.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 287-407: `BriefVersionCard` (~120 lines) with complex nested conditionals | Extract to `src/components/project/BriefVersionCard.tsx` |
| pages/ProjectDetail.tsx | Raw API call | Lines 417-426: `BriefStageViewer` makes raw `fetch('/api/project-chat/${projectId}/briefs')` | Add `getBriefVersions(projectId)` to `ProjectChatService` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 409-476: `BriefStageViewer` (~67 lines) with own query and state | Extract to `src/components/project/BriefStageViewer.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 480-540: `TaskPlanPreview` parses embedded JSON from content with regex | Extract to `src/components/project/TaskPlanPreview.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 546-572: `ValidationResults` display component | Extract to `src/components/project/ValidationResults.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 576-597: `FileManifest` display component | Extract to `src/components/project/FileManifest.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 601-769: `DeliverablePanel` (~168 lines) with own queries, state, and tabs | Extract to `src/components/project/DeliverablePanel.tsx` |
| pages/ProjectDetail.tsx | Raw API call | Lines 621-627: `DeliverablePanel` makes raw `fetch('/api/tasks/${taskId}/attempts')` | Add `getTaskAttempts(taskId)` to `TaskService` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 776-873: `TaskExpandedDetails` (~97 lines) with edit mutation and form state | Extract to `src/components/project/TaskExpandedDetails.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 877-894: `renderEngineModelOptions` utility function | Extract to utils or co-locate with `EngineOverrideChips` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 901-978: `EngineOverrideChips` with own query + mutation | Extract to `src/components/project/EngineOverrideChips.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 980-1602: `StageContent` -- **622 lines** with 12+ `useState` hooks, 8 mutations, raw fetch calls, inline dialog rendering | Extract to `src/components/project/StageContent.tsx` and further decompose into task list, gate panel, add-task form, action buttons |
| pages/ProjectDetail.tsx | Raw API call | Lines 1123-1133: `handleRunTask` makes raw `fetch('/api/tasks/${taskId}/run')` | Add `runTask(taskId)` to `TaskService` |
| pages/ProjectDetail.tsx | Raw API call | Lines 1136-1146: `handleStopTask` makes raw `fetch('/api/tasks/${taskId}/abort')` | Add `abortTask(taskId)` to `TaskService` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 1604-1666: `ImpactBanner` (~62 lines) with own mutations | Extract to `src/components/project/ImpactBanner.tsx` |
| pages/ProjectDetail.tsx | Inline sub-component | Lines 1670-1710: `CostsFooter` with own query and expand state | Extract to `src/components/project/CostsFooter.tsx` |
| pages/ProjectDetail.tsx | Prop drilling | Lines 2132-2151: `StageContent` receives 16 props including drilled state setters | Use `ProjectDetailContext` or move state closer to `StageContent` |
| pages/ProjectDetail.tsx | **Overall** | 2261 lines with **17 inline sub-components** plus the main component | Split into at least 12 separate component files under `src/components/project/` |
| pages/Chat.tsx | Inline sub-component | Lines 27-50: `CopyMessageButton` | Extract to `src/components/chat/CopyMessageButton.tsx` |
| pages/Chat.tsx | Inline sub-component | Lines 54-131: `renderMessageBlocks` (77 lines) complex rendering logic | Extract to `src/components/chat/MessageBlocks.tsx` |
| pages/Chat.tsx | Mixed responsibilities | Lines 152-163: `generateId` UUID utility | Extract to `src/utils/id.ts` |
| pages/Chat.tsx | Inline sub-component | Lines 206-246: `ImageBlock` | Extract to `src/components/chat/ImageBlock.tsx` |
| pages/Chat.tsx | Inline sub-component | Lines 266-328: `ToolCallBlock` (~62 lines) | Extract to `src/components/chat/ToolCallBlock.tsx` |
| pages/Chat.tsx | Inline sub-component | Lines 331-383: `AssistantMessageStats` (~52 lines) | Extract to `src/components/chat/AssistantMessageStats.tsx` |
| pages/Chat.tsx | Raw API call | Lines 396-401: `saveDraftToStorage` makes raw `fetch('/api/chat-draft/...')` PUT | Add `saveChatDraft()` to `ChatService` |
| pages/Chat.tsx | Raw API call | Lines 404-412: `loadDraftFromStorage` makes raw `fetch('/api/chat-draft/...')` GET | Add `loadChatDraft()` to `ChatService` |
| pages/Chat.tsx | Mixed responsibilities | Lines 386-436: Draft persistence logic (save/load/queue with localStorage + server) | Extract to `src/hooks/useChatDraft.ts` |
| pages/Chat.tsx | Business logic in JSX | Lines 522-543: `enrichedMessages` IIFE with complex image-data patching | Extract to a named helper or useMemo |
| pages/Chat.tsx | Mixed responsibilities | Lines 437-484: **28 useState hooks** in a single component | Group into reducers or extract hooks: `useChatSession`, `useChatQueue`, `useChatVoice` |
| pages/Chat.tsx | Duplicate JSX | Lines 1134-1526 (mobile) and 1528-2013 (desktop): **Entire chat UI duplicated** | Compose shared sub-components; use conditional layout wrappers only |
| pages/Chat.tsx | **Overall** | 2013 lines, 7 inline sub-components, 28+ state variables, fully duplicated mobile/desktop | Major refactor needed |
| pages/ProjectChat.tsx | Inline sub-component | Lines 56-88: `PinToCanvasMenu` -- **duplicated in IdeasLab.tsx** | Extract to `src/components/chat/PinToCanvasMenu.tsx` |
| pages/ProjectChat.tsx | Inline sub-component | Lines 93-115: `AnalysisProgressCard` | Extract to `src/components/project/AnalysisProgressCard.tsx` |
| pages/ProjectChat.tsx | Inline sub-component | Lines 119-204: `SessionHistoryDropdown` (~85 lines) | Extract to `src/components/project/SessionHistoryDropdown.tsx` |
| pages/ProjectChat.tsx | Inline sub-component | Lines 208-330: `SessionTranscriptViewer` (~122 lines) with own query, rename/delete | Extract to `src/components/project/SessionTranscriptViewer.tsx` |
| pages/ProjectChat.tsx | Inline sub-component | Lines 334-379: `OverflowMenu` | Extract to `src/components/project/OverflowMenu.tsx` |
| pages/ProjectChat.tsx | Raw API call | Lines 490-507: Draft load/save via raw `fetch('/api/chat-draft/...')` | Use shared draft service |
| pages/ProjectChat.tsx | Business logic in JSX | Lines 557-649: `sendChatMessage` (~92 lines) with SSE handling, auto-retry, queue draining | Extract to `src/hooks/useProjectChatStream.ts` |
| pages/ProjectChat.tsx | Duplicate JSX | Lines 1177-1313: Desktop/mobile chat panels with duplicated message rendering | Extract shared `ChatMessageList` component |
| pages/IdeasLab.tsx | Mixed responsibilities | Lines 37-49: `extractTextFromEventMessage` utility | Extract to `src/utils/chatUtils.ts` |
| pages/IdeasLab.tsx | Business logic in JSX | Lines 52-112: `applyExtractions` (~60 lines) complex async canvas CRUD | Extract to `src/services/IdeasService.ts` or `src/utils/canvasExtractions.ts` |
| pages/IdeasLab.tsx | Inline sub-component | Lines 122-154: `PinToCanvasMenu` -- **duplicate of ProjectChat.tsx version** | Extract to shared `src/components/chat/PinToCanvasMenu.tsx` |
| pages/IdeasLab.tsx | Raw API call | Lines 201-220: Draft load/save via raw `fetch('/api/chat-draft/...')` | Use shared draft service |
| pages/IdeasLab.tsx | Business logic in JSX | Lines 346-409: Gateway event handler (~63 lines) with extraction parsing | Extract to `src/hooks/useIdeasChatHandler.ts` |
| pages/DevOps.tsx | Raw API call | Lines 54-91: **4 raw fetch functions** defined inline (`fetchProjects`, `fetchProjectLogs`, `serviceAction`, `toggleAutoStart`) | Extract to `src/services/DevOpsService.ts` |
| pages/DevOps.tsx | Mixed responsibilities | Lines 11-91: Types + API functions inline in page file | Types to `src/types/devops.ts`, APIs to service |
| pages/DevOps.tsx | Inline sub-component | Lines 106-133: `StageBadge`, `StateIndicator` | Extract to `src/components/devops/StatusIndicators.tsx` |
| pages/DevOps.tsx | Inline sub-component | Lines 145-173: `ToggleSwitch` -- **generic UI component in page file** | Extract to `src/components/ui/ToggleSwitch.tsx` |
| pages/DevOps.tsx | Raw API call | Lines 216-226: `StaticPreviewSection` makes raw `fetch('/api/pipeline/projects/${projectId}/files')` | Add to service layer |
| pages/Dashboard.tsx | Mixed responsibilities | Lines 24-98: 7 utility/helper functions inline | Extract to `src/utils/dashboardUtils.ts` |
| pages/Dashboard.tsx | Inline sub-component | Lines 111-146: `LogEntryRow` (~35 lines) | Extract to `src/components/dashboard/LogEntryRow.tsx` |
| pages/Dashboard.tsx | Inline sub-component | Lines 152-426: `CEODashboard` (~274 lines) with queries, mutations, rendering | Extract to `src/components/dashboard/CEODashboard.tsx` |
| pages/Dashboard.tsx | Inline sub-component | Lines 432-603: `SystemDashboard` (~171 lines) | Extract to `src/components/dashboard/SystemDashboard.tsx` |
| pages/Dashboard.tsx | Inline sub-component | Lines 452-466: `StatCard` defined inside `SystemDashboard` | Extract to `src/components/dashboard/StatCard.tsx` |
| pages/OrgChart.tsx | Raw API call | Lines 326-337: `ConfigModal` makes raw `fetch('/api/models')` | Use `listModels()` from `ModelService` |
| pages/OrgChart.tsx | Inline dialog | Lines 314-413: `ConfigModal` (~99 lines) with custom modal | Extract to `src/components/org/ConfigModal.tsx`, use `Modal` wrapper |
| pages/OrgChart.tsx | Inline sub-component | Lines 80-92: `Toggle` -- **duplicate of DevOps.tsx ToggleSwitch** | Extract to `src/components/ui/Toggle.tsx` |
| pages/OrgChart.tsx | Inline sub-component | Lines 96-123: `ModelSelector` | Extract to `src/components/ui/ModelSelector.tsx` |
| pages/OrgChart.tsx | Inline sub-component | Lines 145-178: `LeaderCard` | Extract to `src/components/org/LeaderCard.tsx` |
| pages/OrgChart.tsx | Inline sub-component | Lines 182-310: `DepartmentCard` (~128 lines) | Extract to `src/components/org/DepartmentCard.tsx` |
| pages/OrgChart.tsx | Mixed responsibilities | Lines 19-76: `DEPT_CONFIG` (~58 lines) | Extract to `src/config/departmentConfig.ts` |

---

## 5. Duplicate Patterns

### 5.1 `formatTokens()` -- 6 copies

The exact same function exists in 5 files despite a canonical version at `ui/format.ts:89`:

| File | Line |
|---|---|
| ui/format.ts | 89 (canonical) |
| pages/Chat.tsx | 812 |
| pages/Sessions.tsx | 10 |
| pages/Dashboard.tsx | 50 |
| pages/Analytics.tsx | 33 |
| components/project/SessionViewerDialog.tsx | 20 |

```ts
// Identical in all 5 copies:
function formatTokens(value: number): string {
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
  return value.toString()
}
```

**Fix:** Delete all copies, import from `@/ui/format`.

### 5.2 `formatDate`/`formatTime` -- 3 competing systems + 10+ inline calls

Three separate date/time formatting systems:
- `services/dateTimeFormat.ts` -- central `formatDate`, `formatTime`, `formatDateTime` (en-AU)
- `infra/format-time/format-datetime.ts` -- Intl.DateTimeFormat with timezone
- `components/project/PipelineLogDialog.tsx:140-156` -- local duplicates
- `hooks/usePipelineRunner.ts:39-47` -- own `formatTime()` and `formatTimeFromIso()`

Plus 10+ raw `new Date(...).toLocaleDateString()` calls across:
`ProjectInfoTab.tsx:163`, `ProjectChat.tsx:170`, `Dashboard.tsx:307,355`, `ProjectDetail.tsx:294,850,1949`, `ProjectChatCanvas.tsx:540`, `IdeasList.tsx:52`, `ProjectReport.tsx:317`, `StatusBar/utils.ts:30,43,53`

**Fix:** Consolidate into `services/dateTimeFormat.ts`, delete local copies, replace raw calls.

### 5.3 `chat-assistant-content` markdown styling -- 7+ copies

The massive Tailwind class string for rendering markdown is copy-pasted:

| File | Line |
|---|---|
| pages/Chat.tsx | 70 |
| pages/IdeasLab.tsx | 552 |
| pages/ProjectChat.tsx | 303, 882, 1203, 1290 |
| components/project/SessionViewerDialog.tsx | 88 |
| components/project/CliSessionDialog.tsx | 196 (variant) |

```tsx
className="chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words
  [&_strong]:font-bold [&_em]:italic
  [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3
  [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5
  [&_code]:font-mono [&_code]:text-[0.78rem] ..."
```

**Fix:** Extract `<AssistantMarkdown text={text} />` component wrapping both the class string and `renderAssistantMarkdown()`.

### 5.4 `ToolCallBlock` / `ToolBlock` -- 3 copies

Three files implement the same expandable tool-call display:

| File | Line | Name |
|---|---|---|
| pages/Chat.tsx | 266 | `ToolCallBlock` |
| components/project/SessionViewerDialog.tsx | 28 | `ToolCallBlock` |
| components/project/CliSessionDialog.tsx | 49 | `ToolBlock` |

All share: expandable section with tool name, Wrench icon, ChevronDown/Up toggle, JSON-formatted input/result panes.

**Fix:** Extract shared `src/components/chat/ToolCallBlock.tsx`.

### 5.5 XL Dialog shell pattern -- 3 files

Three dialogs implement full-screen modals from scratch instead of using `<Modal>`:

| File | Lines |
|---|---|
| components/project/FileExplorerDialog.tsx | 233-284 |
| components/project/SessionViewerDialog.tsx | 287-379 |
| components/project/CliSessionDialog.tsx | 347-452 |

Each repeats identical backdrop click handling, escape key handler, and header pattern:

```tsx
// Identical in all 3:
onClick={(e) => e.target === backdropRef.current && onClose()}
className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"

useEffect(() => {
  const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}, [onClose])
```

**Fix:** Extend `<Modal>` with `size="xl"` or `size="fullscreen"` variant.

### 5.6 Auto-scroll with manual scroll detection -- 2 files

| File | Lines |
|---|---|
| components/project/SessionViewerDialog.tsx | 264-275 |
| components/project/CliSessionDialog.tsx | 152-162 |

```tsx
// Identical in both:
useEffect(() => {
  if (autoScroll && scrollRef.current) {
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }
}, [messages.length, autoScroll])

const handleScroll = useCallback(() => {
  if (!scrollRef.current) return
  const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
  setAutoScroll(scrollHeight - scrollTop - clientHeight < 80)
}, [])
```

**Fix:** Extract `useAutoScroll(dep)` hook returning `{ scrollRef, handleScroll }`.

### 5.7 Loading/Error/Empty state tri-pattern -- 8+ pages

Nearly every page implements the same `isLoading ? skeleton : error ? errorCard : empty ? emptyState : content` pattern independently:

| File | Loading | Error | Empty |
|---|---|---|---|
| Activity.tsx | Custom `ActivitySkeleton` | WifiOff + retry button | "No activity yet" |
| Sessions.tsx | Custom `SessionsSkeleton` | WifiOff + retry button | "No active sessions" |
| Prompts.tsx | "Loading..." text | error text | "No prompts yet" |
| Projects.tsx | animate-pulse divs | error state | empty state |
| Dashboard.tsx | `CardSkeleton` x4 | -- | -- |
| OrgChart.tsx | animate-pulse divs | -- | -- |
| Memory.tsx | -- | -- | "No results" / "No files found" |
| Analytics.tsx | -- | -- | "No projects with data yet" |

Representative error state (identical in Activity.tsx and Sessions.tsx):
```tsx
<Card><CardContent className="py-12 text-center">
  <div className="flex flex-col items-center gap-3">
    <WifiOff className="w-8 h-8 text-accent-red" />
    <p className="text-text-primary font-medium">Connection Error</p>
    <p className="text-text-secondary text-sm">{error.message}</p>
    <Button variant="secondary" size="sm" onClick={() => refetch()}>Retry</Button>
  </div>
</CardContent></Card>
```

**Fix:** Create `<ErrorCard error={error} onRetry={refetch} />`, `<EmptyState message="..." />`, and optionally `<QueryStateWrapper>` that composes them.

### 5.8 Skeleton patterns -- 3 custom + 1 shared

The codebase has a shared `<Skeleton>` and `<CardSkeleton>` in `components/ui/Skeleton.tsx`, but pages create their own:

| File | Line | Custom skeleton |
|---|---|---|
| Activity.tsx | 41-54 | `ActivitySkeleton` (circular + text rows x10) |
| Sessions.tsx | 78-92 | `SessionsSkeleton` (circular + text rows x5) |
| Credits.tsx | 229 | `SkeletonBlock` |

All follow identical `[...Array(N)].map` with `<Skeleton>` composites.

**Fix:** Add `<ListSkeleton rows={N} />` variant to `Skeleton.tsx`.

### 5.9 `formatDuration` -- 3 copies

| File | Line | Function |
|---|---|---|
| infra/format-time/format-duration.ts | -- | 4 canonical variants (canonical) |
| pages/Analytics.tsx | 34 | local `formatDuration` |
| components/project/ProjectReport.tsx | 19 | local `formatDuration` |
| components/project/PipelineLogDialog.tsx | 159 | `formatElapsed` |

**Fix:** Import from `@/infra/format-time/format-duration`.

### 5.10 Session status Badge mapping -- 3 locations

| File | Line |
|---|---|
| pages/Sessions.tsx | 45 |
| pages/Dashboard.tsx | 547 |
| pages/Chat.tsx | 1691 |

All use: `<Badge variant={status === 'active' ? 'success' : status === 'idle' ? 'warning' : 'default'}>`.

Plus more elaborate status mappings in `PipelineLogDialog.tsx:174-188`, `Projects.tsx:17-23`, and throughout `ProjectDetail.tsx`.

**Fix:** Create `<StatusBadge status={status} type="session"|"task"|"project" />` or `statusToVariant()` utility.

### 5.11 Dialog form pattern (Modal + Input + Cancel/Save) -- 4 files

| File | Lines |
|---|---|
| pages/Prompts.tsx | 143 (edit dialog), 183 (add dialog) |
| components/EditSessionLabelDialog.tsx | 53-69 |
| components/NewSessionDialog.tsx | 41-53 |

All repeat: `<Modal> + <div className="space-y-4"> + <Input> + <div className="flex justify-end gap-2 pt-2"> + Cancel/Save buttons`.

**Fix:** Extract `<FormDialog>` wrapper with standard footer.

### 5.12 `fetchJson` helper -- 7 copies

Seven service files each declare the same `fetchJson` helper:

| File | Line |
|---|---|
| services/ProjectService.ts | 7 |
| services/TaskService.ts | 7 |
| services/OrchestratorService.ts | 7 |
| services/IdeasService.ts | 7 |
| services/ImpactService.ts | 7 |
| services/ProjectChatService.ts | 8 |
| services/DepartmentService.ts | 7 |

**Fix:** Extract to `src/services/apiClient.ts` and import everywhere.

### 5.13 `PinToCanvasMenu` -- 2 copies

| File | Lines |
|---|---|
| pages/ProjectChat.tsx | 56-88 |
| pages/IdeasLab.tsx | 122-154 |

Identical component allowing pinning messages to canvas sections.

**Fix:** Extract to `src/components/chat/PinToCanvasMenu.tsx`.

### 5.14 Draft persistence (load/save) -- 3 copies

| File | Lines |
|---|---|
| pages/Chat.tsx | 396-412 |
| pages/ProjectChat.tsx | 490-507 |
| pages/IdeasLab.tsx | 201-220 |

All make raw `fetch('/api/chat-draft/...')` GET/PUT calls with identical patterns.

**Fix:** Extract to `ChatService.loadDraft()` / `ChatService.saveDraft()` or a dedicated `useDraft()` hook.

---

## 6. Missing Abstractions

### Shared Components Needed

| Component | Why | Files that would benefit |
|---|---|---|
| `ConfirmDialog` | Three pages use `window.confirm()` for destructive actions | IdeasLab.tsx, ProjectChat.tsx, Tasks.tsx |
| `EmptyState` | Every page re-implements empty state UI differently | Activity, Sessions, Prompts, Projects, Memory, Analytics, and more |
| `ErrorCard` | Identical error card pattern repeated across pages | Activity, Sessions, Projects, OrgChart |
| `StatusBadge` | Status-to-badge-variant mapping duplicated 5+ times | Sessions, Dashboard, Chat, Projects, ProjectDetail, DevOps |
| `AssistantMarkdown` | Markdown class string + render function duplicated 7+ times | Chat, IdeasLab, ProjectChat, SessionViewerDialog, CliSessionDialog |
| `ToolCallBlock` | Expandable tool display duplicated 3 times | Chat, SessionViewerDialog, CliSessionDialog |
| `FormDialog` | Modal + Input + Cancel/Save footer duplicated 4 times | Prompts, EditSessionLabelDialog, NewSessionDialog |
| `ListSkeleton` | Same skeleton list pattern re-implemented 3+ times | Activity, Sessions, Credits |
| `Toggle` / `ToggleSwitch` | Generic toggle defined inline in 2 page files | DevOps, OrgChart |
| `ModelSelector` | Model dropdown defined inline in page file | OrgChart (also needed by StageSettingsDialog) |

### Shared Hooks Needed

| Hook | Why | Files that would benefit |
|---|---|---|
| `useAutoScroll` | Same auto-scroll + manual detection logic in 2 files | SessionViewerDialog, CliSessionDialog |
| `useChatDraft` | Draft load/save pattern duplicated in 3 files | Chat, ProjectChat, IdeasLab |
| `useConfirmDialog` | Would pair with `ConfirmDialog` component | IdeasLab, ProjectChat, Tasks, ProjectDetail |
| `useChatSession` | Chat.tsx has 28 `useState` hooks that need grouping | Chat.tsx |

### Service Layer Gaps

| Gap | Current state | Fix |
|---|---|---|
| `DevOpsService` | 4 raw fetch functions inline in DevOps.tsx | Create `src/services/DevOpsService.ts` |
| `CreditsService` | Raw fetch in Credits.tsx | Create `src/services/CreditsService.ts` |
| Draft API | 3 files call `/api/chat-draft/...` directly | Add to `ChatService` |
| Task run/abort | Raw fetch in ProjectDetail.tsx | Add `runTask()`, `abortTask()` to `TaskService` |
| Task attempts | Raw fetch in ProjectDetail.tsx | Add `getTaskAttempts()` to `TaskService` |
| Brief versions | Raw fetch in ProjectDetail.tsx | Add `getBriefVersions()` to `ProjectChatService` |
| `apiClient.ts` | `fetchJson` copy-pasted in 7 service files | Create shared `src/services/apiClient.ts` |
| `services/index.ts` barrel | Only exports a few services | Export all services |

---

## 7. Folder Structure Assessment

### Current Structure

```
src/
├── App.tsx, main.tsx, vite-env.d.ts
├── components/
│   ├── ErrorBoundary.tsx, UsagePill.tsx          # Loose files
│   ├── EditSessionLabelDialog.tsx                # Chat-specific, but at root
│   ├── NewSessionDialog.tsx                      # Chat-specific, but at root
│   ├── chat/          (1 file: ChatInputBar.tsx)
│   ├── cli/           (5 files)
│   ├── ideas/         (2 files)
│   ├── layout/        (3 files)
│   ├── project/       (11 files)
│   ├── StatusBar/     (7 files)
│   └── ui/            (7 files: Badge, Button, Card, Input, Modal, Skeleton, Tabs)
├── hooks/             (6 files)
├── infra/format-time/ (3 files)
├── lib/               (1 file: utils.ts -- just cn())
├── pages/             (17 page files)
├── services/          (19 service files)
├── shared/text/       (3 files)
├── theme/             (1 file: tokens.ts)
├── types/             (2 files)
└── ui/                (2 files: format.ts, markdown.ts)
```

### Problems

1. **Four overlapping utility directories:** `lib/`, `ui/`, `infra/`, `shared/` all contain non-component utility code with unclear boundaries.
2. **Pages are monoliths:** The 3 largest pages (ProjectDetail 2261, Chat 2013, ProjectChat 1330) contain entire component trees that should be decomposed.
3. **Loose files in `components/`:** `EditSessionLabelDialog.tsx` and `NewSessionDialog.tsx` are chat-specific but sit at the root.
4. **`services/index.ts` barrel incomplete:** Only exports a few services; consumers import directly from individual files.
5. **Type-based organization doesn't scale:** `pages/` and `components/` are split by type rather than by feature, making it hard to find all code related to a feature.

### Proposed Structure

```
src/
├── app/
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
│
├── components/
│   ├── ui/                          # Design system primitives
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   ├── ConfirmDialog.tsx         # NEW
│   │   ├── EmptyState.tsx            # NEW
│   │   ├── FormDialog.tsx            # NEW
│   │   ├── Input.tsx
│   │   ├── Modal.tsx
│   │   ├── Skeleton.tsx
│   │   ├── StatusBadge.tsx           # NEW
│   │   ├── Tabs.tsx
│   │   ├── Toggle.tsx               # NEW (from DevOps/OrgChart)
│   │   └── index.ts
│   ├── layout/
│   │   ├── PageContainer.tsx
│   │   ├── Sidebar.tsx
│   │   └── MobileAppBar.tsx
│   ├── ErrorBoundary.tsx
│   └── UsagePill.tsx
│
├── features/
│   ├── chat/
│   │   ├── ChatPage.tsx
│   │   ├── AssistantMarkdown.tsx      # NEW shared component
│   │   ├── ChatInputBar.tsx
│   │   ├── CopyMessageButton.tsx      # Extract from Chat.tsx
│   │   ├── EditSessionLabelDialog.tsx
│   │   ├── ImageBlock.tsx             # Extract from Chat.tsx
│   │   ├── MessageBlocks.tsx          # Extract from Chat.tsx
│   │   ├── NewSessionDialog.tsx
│   │   ├── PinToCanvasMenu.tsx        # NEW shared (was duplicated)
│   │   └── ToolCallBlock.tsx          # NEW shared (was triplicated)
│   ├── cli/
│   │   ├── CliTerminalPage.tsx
│   │   ├── CommandExplorer.tsx
│   │   ├── TerminalPanel.tsx
│   │   ├── LogsPanel.tsx
│   │   ├── commandData.ts
│   │   └── types.ts
│   ├── dashboard/
│   │   ├── DashboardPage.tsx
│   │   ├── CEODashboard.tsx           # Extract from Dashboard.tsx
│   │   ├── SystemDashboard.tsx        # Extract from Dashboard.tsx
│   │   └── StatCard.tsx               # Extract from Dashboard.tsx
│   ├── devops/
│   │   ├── DevOpsPage.tsx
│   │   └── DevOpsService.ts           # NEW
│   ├── ideas/
│   │   ├── IdeasLabPage.tsx
│   │   ├── IdeasList.tsx
│   │   └── CanvasPanel.tsx
│   ├── project/
│   │   ├── ProjectsPage.tsx
│   │   ├── ProjectDetailPage.tsx
│   │   ├── ProjectChatPage.tsx
│   │   ├── StageContent.tsx           # Extract from ProjectDetail.tsx
│   │   ├── DeliverablePanel.tsx       # Extract from ProjectDetail.tsx
│   │   ├── BriefVersionCard.tsx       # Extract from ProjectDetail.tsx
│   │   ├── BriefStageViewer.tsx       # Extract from ProjectDetail.tsx
│   │   ├── StageBreadcrumb.tsx        # Extract from ProjectDetail.tsx
│   │   ├── TaskExpandedDetails.tsx    # Extract from ProjectDetail.tsx
│   │   ├── EngineOverrideChips.tsx    # Extract from ProjectDetail.tsx
│   │   ├── ImpactBanner.tsx           # Extract from ProjectDetail.tsx
│   │   ├── CostsFooter.tsx           # Extract from ProjectDetail.tsx
│   │   ├── TaskPlanPreview.tsx        # Extract from ProjectDetail.tsx
│   │   ├── ApplyReviewDialog.tsx
│   │   ├── CliSessionDialog.tsx
│   │   ├── FileExplorerDialog.tsx
│   │   ├── GitHubSection.tsx
│   │   ├── ImportProjectModal.tsx
│   │   ├── PipelineLogDialog.tsx
│   │   ├── ProjectChatCanvas.tsx
│   │   ├── ProjectInfoTab.tsx
│   │   ├── ProjectReport.tsx
│   │   ├── SessionViewerDialog.tsx
│   │   ├── StageSettingsDialog.tsx
│   │   └── statusConfig.ts           # NEW: PROJECT_STAGES, STATUS_CONFIG, etc.
│   ├── analytics/
│   │   └── AnalyticsPage.tsx
│   ├── credits/
│   │   ├── CreditsPage.tsx
│   │   └── CreditsService.ts          # NEW
│   ├── memory/
│   │   └── MemoryPage.tsx
│   ├── org-chart/
│   │   ├── OrgChartPage.tsx
│   │   ├── DepartmentCard.tsx         # Extract from OrgChart.tsx
│   │   ├── LeaderCard.tsx             # Extract from OrgChart.tsx
│   │   ├── ConfigModal.tsx            # Extract from OrgChart.tsx
│   │   └── departmentConfig.ts        # NEW: DEPT_CONFIG
│   ├── sessions/
│   │   └── SessionsPage.tsx
│   ├── tasks/
│   │   └── TasksPage.tsx
│   ├── prompts/
│   │   └── PromptsPage.tsx
│   ├── activity/
│   │   └── ActivityPage.tsx
│   ├── settings/
│   │   └── SettingsPage.tsx
│   └── status-bar/
│       ├── StatusBar.tsx
│       ├── StatusBarCards.tsx
│       ├── StatusChip.tsx
│       ├── MiniProviderCard.tsx
│       ├── useStatusData.ts
│       └── utils.ts
│
├── hooks/                            # Shared cross-feature hooks
│   ├── useAutoScroll.ts               # NEW
│   ├── useChatDraft.ts                # NEW
│   ├── useConfirmDialog.ts            # NEW
│   ├── useCreditsStatus.ts
│   ├── useGatewayStatus.ts
│   ├── useMediaQuery.ts
│   ├── usePipelineRunner.ts
│   ├── useVoiceInput.ts
│   └── useVoiceTTS.ts
│
├── services/
│   ├── index.ts                      # Updated: export ALL services
│   ├── apiClient.ts                  # NEW: shared fetchJson
│   ├── AgentService.ts
│   ├── AppStateService.ts
│   ├── ChatService.ts                # + draft methods
│   ├── CronService.ts
│   ├── DepartmentService.ts
│   ├── GatewayService.ts
│   ├── IdeasService.ts
│   ├── ImpactService.ts
│   ├── LogService.ts
│   ├── MemoryService.ts
│   ├── ModelService.ts
│   ├── OrchestratorService.ts
│   ├── PairingService.ts
│   ├── ProjectChatService.ts         # + getBriefVersions
│   ├── ProjectService.ts
│   ├── PromptsService.ts
│   ├── SessionService.ts
│   └── TaskService.ts                # + runTask, abortTask, getTaskAttempts
│
├── lib/                              # Consolidated utilities
│   ├── utils.ts                      # cn() helper
│   ├── format.ts                     # from ui/format.ts
│   ├── markdown.ts                   # from ui/markdown.ts
│   ├── format-time/                  # from infra/format-time/
│   │   ├── format-datetime.ts
│   │   ├── format-duration.ts
│   │   └── format-relative.ts
│   └── text/                         # from shared/text/
│       ├── assistant-visible-text.ts
│       ├── code-regions.ts
│       └── reasoning-tags.ts
│
├── theme/
│   └── tokens.ts
│
└── types/
    ├── index.ts                      # + Task fields, Brief, PipelineRun, etc.
    └── credits.ts
```

---

## 8. Priority-Ordered Refactor List

### Critical (files actively painful to work in)

| # | Item | Effort | Dependencies | Independent? |
|---|------|--------|-------------|--------------|
| 1 | **Split `ProjectDetail.tsx` (2261 lines)** -- Extract 17 inline sub-components into separate files: `StageContent` (622 lines), `DeliverablePanel` (168 lines), `BriefVersionCard` (120 lines), `TaskExpandedDetails` (97 lines), `EngineOverrideChips` (78 lines), `BriefStageViewer` (67 lines), `ImpactBanner` (62 lines), `StageBreadcrumb` (55 lines), `TaskPlanPreview` (60 lines), `CostsFooter` (40 lines), `ValidationResults` (26 lines), `FileManifest` (21 lines), `ConfirmDialog` (30 lines), `InputDialog` (36 lines), `NoticeDialog` (27 lines), `LastActivityLabel`/`ElapsedTimer` (36 lines) | L | #5 (extend Task/Project types first) | Yes |
| 2 | **Split `Chat.tsx` (2013 lines)** -- Extract 7 sub-components, create `useChatDraft` hook, group 28 useState hooks into custom hooks (`useChatSession`, `useChatQueue`), **unify duplicated mobile/desktop renders** into shared sub-components with layout wrappers | L | #8 (shared ToolCallBlock), #9 (AssistantMarkdown) | Partially |
| 3 | **Split `ProjectChat.tsx` (1330 lines)** -- Extract `PinToCanvasMenu`, `AnalysisProgressCard`, `SessionHistoryDropdown`, `SessionTranscriptViewer`, `OverflowMenu`; extract `useProjectChatStream` hook; unify mobile/desktop chat panels | L | #8, #9 | Partially |
| 4 | **Split `IdeasLab.tsx` (808 lines)** -- Extract `PinToCanvasMenu` (share with ProjectChat), `applyExtractions` to service, `extractTextFromEventMessage` to utils, gateway event handler to hook | M | #8, #9 | Partially |
| 5 | **Extend `Task` and `Project` types in types/index.ts** -- Add missing fields (`status_reason`, `engine_override`, `model_override`, `started_at`, `last_session_key`, `last_attempt`, `github_repo`, `github_push_enabled`, `github_push_pending`, `slug`). Eliminates ~20 `as any` casts in ProjectDetail.tsx alone | S | None | Yes |

### High (duplicate patterns causing maintenance burden)

| # | Item | Effort | Dependencies | Independent? |
|---|------|--------|-------------|--------------|
| 6 | **Extract `apiClient.ts`** -- Deduplicate `fetchJson` from 7 service files into `src/services/apiClient.ts` | S | None | Yes |
| 7 | **Create `DevOpsService.ts`** -- Move 4 inline fetch functions + 3 types from DevOps.tsx to proper service | S | #6 | Yes |
| 8 | **Extract shared `ToolCallBlock`** -- Deduplicate from Chat.tsx, SessionViewerDialog.tsx, CliSessionDialog.tsx | S | None | Yes |
| 9 | **Extract `AssistantMarkdown` component** -- Deduplicate markdown class string + render function from 7+ locations | S | None | Yes |
| 10 | **Extend `Modal` with XL/fullscreen variant** -- Eliminate 3 custom backdrop/escape/header implementations in FileExplorerDialog, SessionViewerDialog, CliSessionDialog | M | None | Yes |
| 11 | **Create `ErrorCard` + `EmptyState` components** -- Replace 8+ pages' ad-hoc loading/error/empty patterns | M | None | Yes |
| 12 | **Delete duplicate `formatTokens`** -- Remove 5 local copies, import from `@/ui/format` | S | None | Yes |
| 13 | **Delete duplicate `formatDuration`** -- Remove 3 local copies, import from `@/infra/format-time` | S | None | Yes |
| 14 | **Create shared `StatusBadge`** -- Replace 5+ inline status-to-badge-variant mappings | S | None | Yes |
| 15 | **Extract `PinToCanvasMenu`** -- Deduplicate from ProjectChat.tsx and IdeasLab.tsx | S | None | Yes |
| 16 | **Create `useChatDraft` hook** -- Deduplicate draft load/save from Chat.tsx, ProjectChat.tsx, IdeasLab.tsx; add draft methods to ChatService | S | None | Yes |
| 17 | **Add missing methods to `TaskService`** -- `runTask()`, `abortTask()`, `getTaskAttempts()` to replace raw fetches in ProjectDetail.tsx | S | None | Yes |
| 18 | **Add `getBriefVersions()` to `ProjectChatService`** -- Replace raw fetch in ProjectDetail.tsx | S | None | Yes |

### Medium (hardcoded values, type safety, moderate files)

| # | Item | Effort | Dependencies | Independent? |
|---|------|--------|-------------|--------------|
| 19 | **Replace `catch (error: any)` with `catch (error: unknown)`** across 14 service catch blocks | S | None | Yes |
| 20 | **Move inline types to `src/types/`** -- `PR`, `GitStatus`, `Project` (DevOps), `ProjectSummary` (Analytics), `PipelineRun`, `LogEntry`, `CliEvent`, `AttemptInfo`, `DisplayItem`, `PendingAttachment`, `QueuedMessage` | S | None | Yes |
| 21 | **Tokenize TerminalPanel.tsx theme** -- Replace 21 hardcoded hex colours with `tokens.colors.*` imports | S | Extend tokens with bright variants | Yes |
| 22 | **Add `tokens.shadow.*` and `tokens.glow.text*`** -- Fill token gaps for Card.tsx, StatusBar.tsx, OrgChart.tsx shadows | S | None | Yes |
| 23 | **Consolidate date/time formatting** -- Delete local `formatDate`/`formatTime` copies, replace 10+ raw `toLocaleDateString()` calls with centralized `dateTimeFormat` | M | None | Yes |
| 24 | **Split `StageSettingsDialog.tsx` (750 lines)** | M | None | Yes |
| 25 | **Split `Dashboard.tsx` (646 lines)** -- Extract `CEODashboard`, `SystemDashboard`, `StatCard`, `LogEntryRow` + move helpers to utils | M | None | Yes |
| 26 | **Split `DevOps.tsx` (629 lines)** -- Extract `StageBadge`, `StateIndicator`, `ToggleSwitch` + inline sub-components | M | #7 | After #7 |
| 27 | **Split `OrgChart.tsx` (531 lines)** -- Extract `DepartmentCard`, `LeaderCard`, `ConfigModal`, `Toggle`, `ModelSelector`, `DEPT_CONFIG` | M | None | Yes |
| 28 | **Extract `useAutoScroll` hook** -- Deduplicate from SessionViewerDialog, CliSessionDialog | S | None | Yes |
| 29 | **Create `FormDialog` wrapper** -- Standardize Cancel/Save footer pattern across Prompts, EditSessionLabelDialog, NewSessionDialog | S | None | Yes |
| 30 | **Update `services/index.ts` barrel** -- Export all services consistently | S | None | Yes |

### Low (minor cleanups, nice-to-haves)

| # | Item | Effort | Dependencies | Independent? |
|---|------|--------|-------------|--------------|
| 31 | **Extract `ListSkeleton` component** -- Replace 3 custom skeleton list implementations | S | None | Yes |
| 32 | **Consolidate utility directories** -- Merge `infra/`, `shared/`, `ui/` into `lib/` | M | Affects many imports | Do last |
| 33 | **Type `icon: any` props** -- Use `React.ComponentType` or Lucide icon type in OrgChart, Tasks, Dashboard, ProjectDetail | S | None | Yes |
| 34 | **Type gateway event handlers** -- Add payload discrimination to `GatewayEvent` type | M | None | Yes |
| 35 | **Move to feature-based folder structure** -- Migrate from `pages/` + `components/` to `features/` organization | L | All other refactors first | No |

---

### Suggested Execution Order

**Phase 1 -- Quick wins (all S, all independent):** #5, #6, #12, #13, #14, #15, #8, #9, #17, #18, #19, #20, #28, #29, #30

**Phase 2 -- Shared components:** #10, #11, #16, #22, #23, #31

**Phase 3 -- File splits (the big ones):** #1, #24, #25, #26, #27, then #2, #3, #4

**Phase 4 -- Structural:** #32, #33, #34, #35
