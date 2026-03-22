import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

describe('Phase 1: Design system tokens', () => {
  const tokens = readSrc('src/theme/tokens.ts')
  const tailwind = readSrc('tailwind.config.js')

  it('tokens has all neon accent colours', () => {
    expect(tokens).toContain("cyan: '#00f0ff'")
    expect(tokens).toContain("magenta: '#ff00e5'")
    expect(tokens).toContain("green: '#00ff88'")
    expect(tokens).toContain("amber: '#ffaa00'")
    expect(tokens).toContain("red: '#ff3355'")
    expect(tokens).toContain("purple: '#aa55ff'")
    expect(tokens).toContain("blue: '#4488ff'")
  })

  it('tokens has glow presets', () => {
    expect(tokens).toContain('glow:')
    expect(tokens).toContain("glow: {")
  })

  it('tokens has status colours', () => {
    expect(tokens).toContain('status:')
    expect(tokens).toContain('needsAttention')
    expect(tokens).toContain('inProgress')
    expect(tokens).toContain('onTrack')
  })

  it('tokens has hierarchy colours', () => {
    expect(tokens).toContain('hierarchy:')
    expect(tokens).toContain('ceo:')
    expect(tokens).toContain('cos:')
    expect(tokens).toContain('department:')
  })

  it('tokens has bg-hover and bg-active', () => {
    expect(tokens).toContain("hover: '#222235'")
    expect(tokens).toContain("active: '#2a2a40'")
  })

  it('tailwind config has all neon colours', () => {
    expect(tailwind).toContain("cyan: '#00f0ff'")
    expect(tailwind).toContain("magenta: '#ff00e5'")
    expect(tailwind).toContain("green: '#00ff88'")
    expect(tailwind).toContain("amber: '#ffaa00'")
    expect(tailwind).toContain("red: '#ff3355'")
    expect(tailwind).toContain("purple: '#aa55ff'")
    expect(tailwind).toContain("blue: '#4488ff'")
  })

  it('tailwind config has glow box-shadows', () => {
    expect(tailwind).toContain("'glow-cyan'")
    expect(tailwind).toContain("'glow-magenta'")
    expect(tailwind).toContain("'glow-green'")
    expect(tailwind).toContain("'glow-amber'")
    expect(tailwind).toContain("'glow-red'")
    expect(tailwind).toContain("'glow-purple'")
  })

  it('tailwind config has glow-pulse animation', () => {
    expect(tailwind).toContain("'glow-pulse'")
    expect(tailwind).toContain('glowPulse')
  })

  it('tailwind config has status colours', () => {
    expect(tailwind).toContain('status:')
    expect(tailwind).toContain("'needs-attention'")
    expect(tailwind).toContain("'in-progress'")
    expect(tailwind).toContain("'on-track'")
  })

  it('tailwind config has hierarchy colours', () => {
    expect(tailwind).toContain('hierarchy:')
    expect(tailwind).toContain('ceo:')
    expect(tailwind).toContain('department:')
  })
})

describe('Phase 1: Card component', () => {
  const card = readSrc('src/components/ui/Card.tsx')

  it('Card supports accent prop', () => {
    expect(card).toContain('accent?:')
    expect(card).toContain('CardAccent')
  })

  it('Card supports glow prop', () => {
    expect(card).toContain('glow?:')
    expect(card).toContain('shadow-glow-cyan')
  })

  it('Card supports glowPulse prop', () => {
    expect(card).toContain('glowPulse?:')
    expect(card).toContain('animate-glow-pulse')
  })

  it('Card has all accent colour options', () => {
    expect(card).toContain("'cyan'")
    expect(card).toContain("'green'")
    expect(card).toContain("'amber'")
    expect(card).toContain("'red'")
    expect(card).toContain("'purple'")
    expect(card).toContain("'magenta'")
    expect(card).toContain("'blue'")
    expect(card).toContain("'none'")
  })

  it('Card accent uses left border pattern', () => {
    expect(card).toContain('border-l-[3px]')
    expect(card).toContain('border-l-accent-cyan')
    expect(card).toContain('border-l-accent-red')
  })
})

describe('Phase 1: Badge component', () => {
  const badge = readSrc('src/components/ui/Badge.tsx')

  it('Badge supports neon colour variants', () => {
    expect(badge).toContain("'cyan'")
    expect(badge).toContain("'magenta'")
    expect(badge).toContain("'green'")
    expect(badge).toContain("'amber'")
    expect(badge).toContain("'purple'")
    expect(badge).toContain("'blue'")
  })

  it('Badge supports dot indicator', () => {
    expect(badge).toContain('dot?:')
    expect(badge).toContain('rounded-full')
  })

  it('Badge uses 15% opacity backgrounds for neon variants', () => {
    expect(badge).toContain('bg-accent-cyan/15')
    expect(badge).toContain('bg-accent-magenta/15')
    expect(badge).toContain('bg-accent-green/15')
  })
})
