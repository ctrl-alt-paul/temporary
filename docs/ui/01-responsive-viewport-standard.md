# Responsive Viewport Standard

## Viewport Classes
- **Narrow mobile**: `<500px`
- **Wide mobile**: `500px–767px`
- **Desktop**: `>=768px`

## Core Rules
1. **Enter inserts newline** in multiline inputs. Sending requires explicit button or `Ctrl/Cmd+Enter`.
2. **No critical interaction depends only on keyboard events.** Provide touch-safe fallbacks.
3. **Minimum touch target: 44px** for primary interactive controls on narrow and wide mobile.
4. **Dialogs**
   - Narrow mobile: full-height sheet or near-fullscreen
   - Wide mobile: large modal / sheet
   - Desktop: standard modal sizes
5. **Page headers and action bars**
   - Narrow mobile: stacked layout
   - Wide mobile: wrap allowed
   - Desktop: inline layout
6. **Forms**
   - Narrow mobile: single column by default
   - Wide mobile: two columns allowed when controls remain comfortable
   - Desktop: normal density
7. **Tables and dense data**
   - Narrow mobile: prefer card/list view
   - Wide mobile: simplified table or card view
   - Desktop: full table
8. **No hover-only affordances** for important actions.

## Shared Component Expectations
- `PageContainer`: adaptive padding by viewport class
- `PageHeader`: stacked on narrow mobile, wrapping on wide mobile
- `Modal` / `FormDialog`: viewport-aware shell and action layout
- `Button`, `Input`, `Select`, `TagInput`: touch-safe sizing and mobile-safe behaviour

## Acceptance Criteria
- Every major page remains usable at `<500px`, `500–767px`, and `>=768px`
- Primary actions are visible and tappable without zoom
- Dialogs are fully usable on narrow mobile without clipped controls
- Multiline composition flows do not accidentally submit
