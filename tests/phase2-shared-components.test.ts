import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

// ── R14: Modal size variants ───────────────────────────────────────────

describe('R14: Modal size variants', () => {
  const modal = readSrc('src/components/ui/Modal.tsx')

  it('Modal accepts a size prop', () => {
    expect(modal).toContain("size?: ModalSize")
    expect(modal).toContain("size = 'md'")
  })

  it('Modal has all size variants in the sizeClasses map', () => {
    expect(modal).toContain("sm: 'max-w-sm'")
    expect(modal).toContain("md: 'max-w-lg'")
    expect(modal).toContain("lg: 'max-w-2xl'")
    expect(modal).toContain("xl: 'max-w-6xl")
    expect(modal).toContain("fullscreen: 'max-w-none")
  })

  it('Modal has Escape key handler', () => {
    expect(modal).toContain("e.key === 'Escape'")
    expect(modal).toContain('addEventListener')
    expect(modal).toContain('removeEventListener')
  })

  it('Modal uses overflow-auto for large sizes', () => {
    expect(modal).toContain("isLarge ? 'overflow-auto' : 'overflow-hidden'")
  })
})

describe('R14: Dialog files use Modal', () => {
  it('FileExplorerDialog imports and uses Modal', () => {
    const src = readSrc('src/features/project/FileExplorerDialog.tsx')
    expect(src).toContain("import { Modal }")
    expect(src).toContain('<Modal')
    expect(src).toContain('size="xl"')
    // Should NOT have backdropRef or manual Escape handler
    expect(src).not.toContain('backdropRef')
    expect(src).not.toContain("e.key === 'Escape'")
  })

  it('SessionViewerDialog imports and uses Modal', () => {
    const src = readSrc('src/features/project/SessionViewerDialog.tsx')
    expect(src).toContain("import { Modal }")
    expect(src).toContain('<Modal')
    expect(src).toContain('size="xl"')
    expect(src).not.toContain('backdropRef')
    // Should not have its own Escape handler
    expect(src).not.toContain("window.addEventListener('keydown'")
  })

  it('CliSessionDialog imports and uses Modal', () => {
    const src = readSrc('src/features/project/CliSessionDialog.tsx')
    expect(src).toContain("import { Modal }")
    expect(src).toContain('<Modal')
    expect(src).toContain('size="xl"')
    expect(src).not.toContain('backdropRef')
  })
})

// ── R15: ErrorCard, EmptyState, ListSkeleton ───────────────────────────

describe('R15: ErrorCard component', () => {
  const src = readSrc('src/components/ui/ErrorCard.tsx')

  it('exports ErrorCard function', () => {
    expect(src).toContain('export function ErrorCard')
  })

  it('accepts error and onRetry props', () => {
    expect(src).toContain('error:')
    expect(src).toContain('onRetry?:')
  })

  it('renders WifiOff icon by default', () => {
    expect(src).toContain("icon: Icon = WifiOff")
  })

  it('renders a retry button when onRetry is provided', () => {
    expect(src).toContain('{onRetry && (')
    expect(src).toContain('Retry')
  })

  it('uses Card and CardContent', () => {
    expect(src).toContain('Card')
    expect(src).toContain('CardContent')
  })
})

describe('R15: EmptyState component', () => {
  const src = readSrc('src/components/ui/EmptyState.tsx')

  it('exports EmptyState function', () => {
    expect(src).toContain('export function EmptyState')
  })

  it('accepts icon, message, description, and action props', () => {
    expect(src).toContain('icon?:')
    expect(src).toContain('message:')
    expect(src).toContain('description?:')
    expect(src).toContain('action?:')
  })

  it('renders the message text', () => {
    expect(src).toContain('{message}')
  })

  it('conditionally renders icon, description, and action', () => {
    expect(src).toContain('{Icon &&')
    expect(src).toContain('{description &&')
    expect(src).toContain('{action &&')
  })
})

describe('R15: ListSkeleton component', () => {
  const src = readSrc('src/components/ui/ListSkeleton.tsx')

  it('exports ListSkeleton function', () => {
    expect(src).toContain('export function ListSkeleton')
  })

  it('defaults rows to 5', () => {
    expect(src).toContain('rows = 5')
  })

  it('supports showAvatar prop', () => {
    expect(src).toContain('showAvatar')
    expect(src).toContain("variant=\"circular\"")
  })

  it('uses the Skeleton primitive', () => {
    expect(src).toContain("import { Skeleton }")
    expect(src).toContain('<Skeleton')
  })
})

describe('R15: Barrel exports', () => {
  const barrel = readSrc('src/components/ui/index.ts')

  it('exports ErrorCard', () => {
    expect(barrel).toContain("export { ErrorCard }")
  })

  it('exports EmptyState', () => {
    expect(barrel).toContain("export { EmptyState }")
  })

  it('exports ListSkeleton', () => {
    expect(barrel).toContain("export { ListSkeleton }")
  })
})

describe('R15: Pages use shared components', () => {
  it('Activity.tsx uses ErrorCard and ListSkeleton', () => {
    const src = readSrc('src/features/activity/ActivityPage.tsx')
    expect(src).toContain('ErrorCard')
    expect(src).toContain('ListSkeleton')
    expect(src).toContain('EmptyState')
    // Should not have inline ActivitySkeleton
    expect(src).not.toContain('function ActivitySkeleton')
  })

  it('Sessions.tsx uses ErrorCard and ListSkeleton', () => {
    const src = readSrc('src/features/sessions/SessionsPage.tsx')
    expect(src).toContain('ErrorCard')
    expect(src).toContain('ListSkeleton')
    expect(src).toContain('EmptyState')
    // Should not have inline SessionsSkeleton
    expect(src).not.toContain('function SessionsSkeleton')
  })

  it('Prompts.tsx uses shared components', () => {
    const src = readSrc('src/features/prompts/PromptsPage.tsx')
    expect(src).toContain('EmptyState')
    expect(src).toContain('ListSkeleton')
  })

  it('Projects.tsx uses ErrorCard and EmptyState', () => {
    const src = readSrc('src/features/project/ProjectsPage.tsx')
    expect(src).toContain('ErrorCard')
    expect(src).toContain('EmptyState')
  })

  it('Memory.tsx uses EmptyState', () => {
    const src = readSrc('src/features/memory/MemoryPage.tsx')
    expect(src).toContain('EmptyState')
  })

  it('Analytics.tsx uses EmptyState', () => {
    const src = readSrc('src/features/analytics/AnalyticsPage.tsx')
    expect(src).toContain('EmptyState')
  })
})

// ── R16: Design tokens expansion ───────────────────────────────────────

describe('R16: Token expansion', () => {
  const tokens = readSrc('src/theme/tokens.ts')

  it('has shadow tokens', () => {
    expect(tokens).toContain('shadow:')
    expect(tokens).toContain("card: '0 4px 24px")
    expect(tokens).toContain("cardHover: '0 8px 32px")
    expect(tokens).toContain("elevated: '0 8px 40px")
  })

  it('has fontSize tokens', () => {
    expect(tokens).toContain('fontSize:')
    expect(tokens).toContain('mono: 14')
  })

  it('has bright accent colour variants', () => {
    expect(tokens).toContain("redBright: '#ff5577'")
    expect(tokens).toContain("greenBright: '#33ffaa'")
    expect(tokens).toContain("amberBright: '#ffcc33'")
    expect(tokens).toContain("blueBright: '#66aaff'")
    expect(tokens).toContain("magentaBright: '#ff33ee'")
    expect(tokens).toContain("cyanBright: '#33f5ff'")
    expect(tokens).toContain("whiteBright: '#ffffff'")
  })

  it('has text-shadow glow presets', () => {
    expect(tokens).toContain("textCyan: '0 0 12px")
    expect(tokens).toContain("textGreen: '0 0 10px")
  })
})

describe('R16: Token usage in components', () => {
  it('TerminalPanel uses tokens for theme', () => {
    const src = readSrc('src/features/cli/TerminalPanel.tsx')
    expect(src).toContain("import { tokens }")
    expect(src).toContain('tokens.colors.bg.primary')
    expect(src).toContain('tokens.colors.accent.cyan')
    expect(src).toContain('tokens.colors.accent.redBright')
    expect(src).toContain('tokens.fontSize.mono')
    // Should NOT have raw hex values in the theme object
    expect(src).not.toMatch(/background:\s*'#/)
    expect(src).not.toMatch(/foreground:\s*'#/)
  })

  it('Card uses tokens for shadow', () => {
    const src = readSrc('src/components/ui/Card.tsx')
    expect(src).toContain("import { tokens }")
    expect(src).toContain('tokens.shadow.card')
    expect(src).toContain('tokens.shadow.cardHover')
    // Should not have raw shadow strings
    expect(src).not.toContain("'0 4px 24px rgba")
    expect(src).not.toContain("'0 8px 32px rgba")
  })

  it('StatusBar uses tokens for glow', () => {
    const src = readSrc('src/features/status-bar/StatusBar.tsx')
    expect(src).toContain("import { tokens }")
    expect(src).toContain('tokens.glow.textCyan')
    expect(src).toContain('tokens.glow.textGreen')
    // Should not have raw glow strings
    expect(src).not.toContain("'0 0 12px rgba(0, 240, 255")
    expect(src).not.toContain("'0 0 10px rgba(0, 255, 136")
  })

  it('OrgChart uses tokens for elevated shadow', () => {
    const src = readSrc('src/features/org-chart/LeaderCard.tsx')
    expect(src).toContain("import { tokens }")
    expect(src).toContain('tokens.shadow.elevated')
  })
})
