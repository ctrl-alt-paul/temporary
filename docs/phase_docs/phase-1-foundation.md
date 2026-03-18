# Phase 1: Foundation

Setup project, routing, theme system, polished components, and app shell.

## Goals

- [ ] Initialize Vite + React + TypeScript project
- [ ] Install dependencies (Tailwind, Framer Motion, React Router, React Query, Lucide)
- [ ] Configure Tailwind with theme tokens
- [ ] Create theme system (colors, spacing, radius, tokens)
- [ ] Build polished UI components with glassmorphism and animations:
  - [ ] Button (primary, secondary, ghost variants)
  - [ ] Card (glassmorphism, hover effects)
  - [ ] Input
  - [ ] Badge
  - [ ] Skeleton (loading shimmer)
  - [ ] Modal
  - [ ] Tabs
- [ ] Build layout components (Sidebar, Header, PageContainer)
- [ ] Set up React Router with routes
- [ ] Implement GatewayService with WebSocket client
- [ ] Create App shell with navigation

## Deliverables

- Working project scaffold
- Theme tokens in `src/theme/tokens.ts`
- **Polished UI components** in `src/components/ui/` with:
  - Glassmorphism styling
  - Framer Motion animations
  - Skeleton loaders
  - Consistent design language
- Layout components in `src/components/layout/`
- GatewayService in `src/services/GatewayService.ts`
- Routes: Dashboard, Activity, Chat, Sessions, Memory, Projects

## Tech Stack

- Vite
- React 18
- TypeScript
- Tailwind CSS
- Framer Motion
- React Router
- React Query
- Lucide React

## UI Component Checklist

All components must include:
- [ ] Theme tokens for all colors/spacing
- [ ] Glassmorphism effect (backdrop blur)
- [ ] Framer Motion hover/press animations
- [ ] Skeleton loader for loading state
- [ ] Dark mode (default)

## Notes

- Theme must use CSS variables for easy theming
- Sidebar collapsible with icons + labels
- GatewayService handles reconnection automatically
- Build polished components once, reuse throughout
