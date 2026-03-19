# Component Library

Reusable UI components. All live under `src/components/`. Feature-specific UI (e.g. agent cards, session rows) is inline in pages, not in a separate features folder.

## Primitive components (`src/components/ui/`)

| Component | Description |
|-----------|-------------|
| `Button` | Primary, secondary, ghost, danger; sizes sm/md/lg |
| `Card` | Container; optional `hoverable`, `glass`. Subcomponents: `CardHeader`, `CardContent`, `CardTitle`, `CardDescription` |
| `Modal` | Dialog with optional title; `open`, `onClose`, `title`, `children` |
| `Input` | Text input with label |
| `Badge` | Status badges (default, success, warning, error, info) |
| `Skeleton` | Loading placeholder; `CardSkeleton` for card shape |
| `Tabs` | Tab navigation: `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` |

## Layout (`src/components/layout/`)

| Component | Description |
|-----------|-------------|
| `Sidebar` | Collapsible nav sidebar (desktop) |
| `MobileAppBar` | Logo + title; tap opens nav dropdown (mobile only) |
| `PageContainer` | Page wrapper with padding and entrance animation |
| `PageHeader` | Title, optional description, optional actions row |

## Other

| Component | Description |
|-----------|-------------|
| `ErrorBoundary` | `src/components/ErrorBoundary.tsx` — catches render errors, shows fallback and reload |
| `EditSessionLabelDialog` | `src/components/EditSessionLabelDialog.tsx` — modal to set or clear session label (sessions.patch); used on Chat |

## Patterns

**Button:** `variant="primary"|"secondary"|"ghost"|"danger"`, `size="sm"|"md"|"lg"`.

**Card:** Use `Card`, `CardHeader`, `CardTitle`, `CardContent` (and optionally `CardDescription`).

**Modal:** `<Modal open={open} onClose={() => setOpen(false)} title="Title">content</Modal>` — no separate header/body/footer components.

**Tabs:** Wrap list and panels in `Tabs`; use `TabsList` + `TabsTrigger` and `TabsContent` with matching `value`.
