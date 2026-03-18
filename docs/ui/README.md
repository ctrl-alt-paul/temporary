# UI

Visual design system and component guidelines.

## Theme System

All styling uses central design tokens. See `src/theme/tokens.ts`.

### Colors (Dark Mode Default)

| Token | Hex | Usage |
|-------|-----|-------|
| `bg-primary` | `#0D0D0F` | Main background |
| `bg-secondary` | `#121214` | Card backgrounds |
| `bg-tertiary` | `#1A1A1D` | Elevated surfaces |
| `border` | `#27272A` | Subtle borders |
| `text-primary` | `#FAFAFA` | Main text |
| `text-secondary` | `#A1A1AA` | Muted text |
| `accent-cyan` | `#00D9FF` | Primary accent |
| `accent-purple` | `#A855F7` | Secondary accent |
| `accent-green` | `#10B981` | Success/online |
| `accent-red` | `#EF4444` | Error/offline |
| `accent-yellow` | `#F59E0B` | Warning |

### Spacing

- `space-xs`: 4px
- `space-sm`: 8px
- `space-md`: 16px
- `space-lg`: 24px
- `space-xl`: 32px

### Radius

- `radius-sm`: 4px
- `radius-md`: 8px
- `radius-lg`: 12px
- `radius-full`: 9999px

## Glassmorphism

Cards use subtle backdrop blur:
```css
background: rgba(18, 18, 20, 0.8);
backdrop-filter: blur(12px);
border: 1px solid rgba(255, 255, 255, 0.05);
```

## Animations (Framer Motion)

- **Page transitions:** Fade + slide (150ms)
- **Card hover:** Scale 1.02 + shadow lift
- **Loading:** Skeleton shimmer
- **Micro-interactions:** Button press scale

## Component Guidelines

- All components in `src/components/`
- Use theme tokens for all shared values
- Extract modals/dialogs to separate files
- Keep props clean and predictable
- Support dark mode (default)

## File Structure

```
src/components/
├── ui/                 # Primitives
│   ├── Button.tsx
│   ├── Card.tsx
│   ├── Modal.tsx
│   ├── Input.tsx
│   ├── Skeleton.tsx
│   └── Badge.tsx
├── layout/             # Layout
│   ├── Sidebar.tsx
│   ├── MobileAppBar.tsx
│   ├── PageContainer.tsx
└── features/           # Feature components
    ├── AgentCard.tsx
    ├── SessionRow.tsx
    └── LogEntry.tsx
```

## Responsive / mobile

Layout switches at 768px: sidebar on desktop, top bar + nav dropdown on mobile. Chat is the default mobile screen. See [Mobile layout](./mobile-layout.md).

## See Also

- [Theme Tokens](../types/README.md)
- [Component Library](./components.md)
