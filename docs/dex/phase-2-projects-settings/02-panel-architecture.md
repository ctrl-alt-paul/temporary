# Panel architecture

## The shared component

`src/features/project/settings/ProjectSettingsPanel.tsx` (new in P2a).

**Signature:**

```ts
interface Props {
  projectId: string
  onClose?: () => void
}
```

**Design principles:**

- **No modal wrapper.** The panel itself is the content. Callers wrap it in `<Modal>` (project detail page) or a slide-out drawer / modal (Dex HQ chat header — implementation slice P2c picks the container). Decoupling container from content means the same panel renders in both contexts without forking.
- **Tabs via the canonical primitive** — `Tabs` / `TabsList` / `TabsTrigger` / `TabsContent` from `src/components/ui/Tabs.tsx` (used already in `DexSettingsPage.tsx` and elsewhere). `layoutId="activeTab"` for the animated pill underline.
- **React Query per pill.** Each section owns its own `useQuery` keyed on `[concern, projectId]` so one failing pill doesn't block the others.
- **Auto-save per field.** Same pattern as `DexSettingsPage.tsx` — no "Save" button for individual fields. Mutations fire on change. Status indicator ("Saved" / "Saving…" / "Failed") sits in the footer.
- **Preset bar is sticky top.** Four buttons (Production / Smoke / Background / Off-hours) + preview-diff modal. One POST per preset via the new `/apply-preset` endpoint.
- **Escape hatch during migration.** An "Open legacy dialog" link in the footer routes back to `StageSettingsDialog` for CEO to cross-check. Removed at P2e.

## Sub-component layout

```
src/features/project/settings/
├── ProjectSettingsPanel.tsx          (root — tabs, preset bar, footer)
├── sections/
│   ├── GeneralSection.tsx            (NEW)
│   ├── EnginePinsSection.tsx         (NEW — ports StageSettingsDialog's Engine + Approvals + per-stage table)
│   ├── QaSection.tsx                 (NEW)
│   ├── NotificationsSection.tsx      (NEW — storage path depends on Open Decision A)
│   ├── ReportsSection.tsx            (NEW)
│   ├── IntegrationsSection.tsx       (NEW — lifts GitHubDocsTab content)
│   └── DangerZoneSection.tsx         (NEW — lifts ProjectCard.ToolPermissionsSection)
└── presets/
    ├── PresetBar.tsx                 (NEW — 4 buttons + apply trigger)
    └── PresetDiffModal.tsx           (NEW — shows diff before CEO confirms)
```

Each section file stays under 400 lines (target) / 700 (hard cap per workspace coding standards). If a section grows past 400 during implementation, it splits further into `.../sections/qa/` sub-modules.

Components that get lifted (not rewritten):

- `ToolPermissionsSection` from `ProjectCard.tsx` → `DangerZoneSection.tsx`. Pure relocation + prop cleanup.
- `GitHubSection` from `src/features/project/GitHubSection.tsx` → stays where it is; `IntegrationsSection` imports it unchanged.
- README-update button from `GitHubDocsTab.tsx` → inline in `IntegrationsSection.tsx`.

## Entry point A — project detail page

**Current mount** at `src/features/project/ProjectDetailPage.tsx:568-570`:

```tsx
{showStageSettings && (
  <StageSettingsDialog
    projectId={project.id}
    open={showStageSettings}
    onClose={() => setShowStageSettings(false)}
  />
)}
```

**After P2a:**

```tsx
{showProjectSettings && (
  <Modal
    open
    onClose={() => setShowProjectSettings(false)}
    className="max-w-6xl h-[85dvh] flex flex-col"
  >
    <ProjectSettingsPanel
      projectId={project.id}
      onClose={() => setShowProjectSettings(false)}
    />
  </Modal>
)}
```

The breadcrumb button at `ProjectDetailPage.tsx:384` stays unchanged. Only the mounted dialog changes. State variable renames from `showStageSettings` → `showProjectSettings` for clarity.

**Modal sizing — `className` not `size`:** `src/components/ui/Modal.tsx:9` defines `sm|md|lg|xl|fullscreen`; there is no preset that matches what Phase 2 needs. P2a passes the sizing via `className`:

- `max-w-6xl` — wider than StageSettingsDialog's `max-w-3xl`. Phase 2 has 7 pills vs 5 tabs, plus a wider per-stage table on the Engine pins pill (engine + model + approval + wireframe + min tier columns all on one row) and broad 6-row authority-overrides list on General. CEO tried `max-w-4xl` and reported content still cramped (2026-04-22 screenshot); bumped to `6xl` (1152px — same as Modal's built-in `xl` preset).
- `h-[85dvh]` — **fixed** height, not a `max-h` cap. Without this, tabs with few fields (Notifications, Reports) collapse the modal because content-height drives the flex container. Fixed height keeps the panel stable as CEO moves between pills. On narrow-mobile (where `mobileFullscreen` is active), twMerge gives the user className last precedence so the modal is 85dvh tall instead of 100dvh — acceptable trade-off given the fixed-shape requirement.
- `flex flex-col` — required so the panel's internal `flex-1 min-h-0 overflow-y-auto` tab content region fills and scrolls inside the fixed-height container.

## Entry point B — Dex HQ project chat header (new)

**Current header** at `src/features/dex/components/ChatPanel.tsx:177-202` renders engine + model selectors + resume status in a flex row. **Nothing else there today** — no gear icon, no settings entry.

**After P2c:**

- Append `<Button icon={Settings} title="Project settings" />` to the end of the flex row.
- Render it ONLY when `session.type === 'project'` AND `session.project_id` is truthy (guard at render time).
- Click opens `<Modal className="max-w-6xl h-[85dvh] flex flex-col">` wrapping `<ProjectSettingsPanel projectId={session.project_id} />` — same geometry as the project detail page mount (see Entry point A's note on Modal sizing).
- Chat messages query at `ChatPanel.tsx:53-58` (keyed on `session.id`) is orthogonal to the panel — it continues streaming in the background. No shared React state.

Closing the modal unmounts the panel. On next open, React Query serves cached data for that projectId if fresh, refetches if stale.

## Why a panel, not a dialog per context

If each context had its own panel, drift would creep in (one becomes a 7-pill panel, the other a 5-pill dialog). Sharing the component guarantees feature parity and makes maintenance cost one instead of two. The two contexts differ only in the wrapping container (modal vs slide-out) which is the caller's decision.

## Why not a Tabs wrapper around the existing StageSettingsDialog

Three reasons:

1. `StageSettingsDialog` has 858 lines with 5 tabs. It's already over the target 400-line per-file guidance. Bolting 2 more tabs pushes it toward the 700 cap.
2. Its tab list doesn't match the new 7-pill spec. Engine + Approvals + Execution tabs collapse into Engine pins; Dex tab collapses into General; GitHub & Docs becomes its own Integrations pill.
3. Reusing the name would muddy the migration. Deleting `StageSettingsDialog` at P2e is the clean break.

## Rename checklist at P2a

| Old | New | Why |
|---|---|---|
| `showStageSettings` state | `showProjectSettings` | panel is broader than just stage settings |
| `StageSettingsDialog` mount (site #1) | `ProjectSettingsPanel` in `<Modal>` | replacement |
| "Stage Settings" button label | "Settings" | label already matches today on project detail page; Dex HQ ProjectCard label "Stage Settings" becomes "Settings" at P2d |
