# Component Library

Reusable UI components for Mission Control.

## Primitive Components (`src/components/ui/`)

| Component | Description |
|-----------|-------------|
| `Button` | Primary, secondary, ghost variants |
| `Card` | Glassmorphism card container |
| `Modal` | Dialog/modal component |
| `Sheet` | Slide-out panel |
| `Input` | Text input with label |
| `Select` | Dropdown selector |
| `Badge` | Status badges |
| `Skeleton` | Loading skeleton |
| `Avatar` | Agent/user avatar |
| `Tabs` | Tab navigation |
| `Table` | Data table |
| `Toast` | Notification toasts |

## Layout Components (`src/components/layout/`)

| Component | Description |
|-----------|-------------|
| `Sidebar` | Collapsible navigation sidebar (desktop) |
| `MobileAppBar` | Logo + title; tap opens nav dropdown (mobile only) |
| `PageContainer` | Page wrapper with padding |
| `RightPanel` | Optional contextual panel |

## Feature Components (`src/components/features/`)

| Component | Description |
|-----------|-------------|
| `AgentCard` | Agent summary card |
| `AgentList` | List of agents |
| `SessionRow` | Session table row |
| `LogEntry` | Single log entry |
| `CronJobRow` | Cron job list item |
| `PairingRequest` | Pairing request card |

## Component Patterns

### Button

```tsx
<Button variant="primary" size="md">
  Action
</Button>
```

### Card

```tsx
<Card hoverable>
  <CardHeader>Title</CardHeader>
  <CardContent>Content</CardContent>
</Card>
```

### Modal

```tsx
<Modal open={open} onClose={() => setOpen(false)}>
  <ModalHeader>Title</ModalHeader>
  <ModalBody>Content</ModalBody>
  <ModalFooter>Actions</ModalFooter>
</Modal>
```

## Guidelines

- All components use theme tokens
- Support dark mode (default)
- Have consistent prop patterns
- Extract to separate file when substantial
- Document props with JSDoc
