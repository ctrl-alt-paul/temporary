# Design — Visual System & Components

## Files to Create
Write these files to `{PROJECT_DIRECTORY}/docs/design/`:

1. **`visual-system.md`** — colour palette (with CSS custom property names), typography scale, spacing system, elevation/shadow tokens, glow/effect definitions
2. **`components.md`** — every UI component: name, purpose, variants/states, props, responsive behavior
3. **`wireframes.md`** — screen layouts as structured descriptions (not images). Include element positioning, sizing, and responsive breakpoints
4. **`interactions.md`** — animations, transitions, micro-interactions, hover/focus/active states, timing curves
5. **`responsive.md`** — breakpoint definitions, layout shifts, touch targets, mobile-specific adaptations
6. **`accessibility.md`** — colour contrast ratios, focus indicators, ARIA roles, keyboard navigation, screen reader considerations

## Design Token System
- Define ALL visual values as CSS custom properties: `--color-primary`, `--spacing-md`, `--font-size-lg`, etc.
- Engineering will use these tokens directly — never hardcoded hex values or pixel sizes
- Group tokens: colors, spacing, typography, borders, shadows, animations

## Component Framework Guidance
For projects using component frameworks (React, Vue, etc.):
- Specify component hierarchy: layout → page → section → widget
- For each component: name, props/variants, states (default/hover/active/disabled/loading/error)
- Identify reusable patterns that Engineering should build as shared components:
  - Modal/dialog template
  - Form layout (labels, inputs, validation states)
  - Card layout (header, body, actions)
  - Table layout (headers, rows, pagination, sorting)
  - Navigation patterns (sidebar, tabs, breadcrumbs)

## For Non-Framework Projects (vanilla HTML/CSS/JS)
- Define CSS class naming convention
- Specify which visual patterns should be reusable CSS classes vs one-off styles
- Document the HTML structure patterns for common elements
