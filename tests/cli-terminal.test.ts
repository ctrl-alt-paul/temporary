import { describe, it, expect } from 'vitest'
import { commands, categories, filterCommands } from '../src/components/cli/commandData'
import type { Command, CommandCategory, ConnectionStatus, TerminalMessage } from '../src/components/cli/types'

// ── Command data integrity ──

describe('Command data integrity', () => {
  it('every command has all required fields with non-empty values', () => {
    for (const cmd of commands) {
      expect(cmd.cmd).toBeTruthy()
      expect(cmd.desc).toBeTruthy()
      expect(cmd.category).toBeTruthy()
      expect(cmd.tags.length).toBeGreaterThan(0)
      for (const tag of cmd.tags) {
        expect(tag).toBeTruthy()
      }
    }
  })

  it('has no duplicate commands', () => {
    const seen = new Set<string>()
    for (const cmd of commands) {
      expect(seen.has(cmd.cmd)).toBe(false)
      seen.add(cmd.cmd)
    }
  })

  it('all commands have valid categories from the known set', () => {
    const validCategories: CommandCategory[] = [
      'Setup & Onboarding', 'Gateway', 'Status & Health', 'Config', 'Channels',
      'Models', 'Memory', 'Sessions', 'Skills', 'Agents', 'Cron', 'Plugins',
      'Hooks', 'Messages', 'Devices', 'Nodes', 'Security', 'Browser', 'Backup',
      'Updates', 'Sandbox', 'System', 'Other',
    ]
    for (const cmd of commands) {
      expect(validCategories).toContain(cmd.category)
    }
  })

  it('every command has at least one tag', () => {
    for (const cmd of commands) {
      expect(cmd.tags.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('all tags are lowercase strings', () => {
    for (const cmd of commands) {
      for (const tag of cmd.tags) {
        expect(tag).toBe(tag.toLowerCase())
      }
    }
  })

  it('categories array contains all unique categories from commands', () => {
    const fromCommands = new Set(commands.map((c) => c.category))
    expect(categories.length).toBe(fromCommands.size)
    for (const cat of categories) {
      expect(fromCommands.has(cat)).toBe(true)
    }
  })
})

// ── Search / filter logic ──

describe('filterCommands', () => {
  it('returns all commands when no filters applied', () => {
    expect(filterCommands('', null)).toHaveLength(commands.length)
  })

  it('filters by category', () => {
    const gatewayCommands = filterCommands('', 'Gateway')
    expect(gatewayCommands.length).toBeGreaterThan(0)
    for (const cmd of gatewayCommands) {
      expect(cmd.category).toBe('Gateway')
    }
  })

  it('filters by search term in command name', () => {
    const results = filterCommands('gateway start', null)
    expect(results.some((c) => c.cmd === 'openclaw gateway start')).toBe(true)
  })

  it('filters by search term in description', () => {
    const results = filterCommands('wizard', null)
    expect(results.some((c) => c.cmd === 'openclaw onboard')).toBe(true)
  })

  it('filters by tag', () => {
    const results = filterCommands('systemd', null)
    expect(results.some((c) => c.cmd === 'openclaw gateway install')).toBe(true)
  })

  it('combines search and category filter', () => {
    const results = filterCommands('start', 'Gateway')
    expect(results.every((c) => c.category === 'Gateway')).toBe(true)
    expect(results.some((c) => c.cmd.includes('start'))).toBe(true)
  })

  it('returns empty array for non-matching search', () => {
    expect(filterCommands('zzz_nonexistent_zzz', null)).toHaveLength(0)
  })

  it('search is case-insensitive', () => {
    const lower = filterCommands('gateway', null)
    const upper = filterCommands('GATEWAY', null)
    expect(lower.length).toBe(upper.length)
  })
})

// ── Terminal WebSocket message format ──

describe('Terminal WebSocket message format', () => {
  it('input message has correct shape', () => {
    const msg: TerminalMessage = { type: 'input', data: 'ls\n' }
    expect(msg.type).toBe('input')
    expect(typeof msg.data).toBe('string')
  })

  it('resize message has correct shape', () => {
    const msg: TerminalMessage = { type: 'resize', cols: 120, rows: 40 }
    expect(msg.type).toBe('resize')
    expect(typeof msg.cols).toBe('number')
    expect(typeof msg.rows).toBe('number')
  })
})

// ── Type export checks ──

describe('Module exports', () => {
  it('commandData exports commands array and filterCommands function', () => {
    expect(Array.isArray(commands)).toBe(true)
    expect(typeof filterCommands).toBe('function')
    expect(Array.isArray(categories)).toBe(true)
  })

  it('types are usable at compile time', () => {
    // These are compile-time checks — if the imports succeed, the types are valid
    const cmd: Command = commands[0]
    const cat: CommandCategory = cmd.category
    const status: ConnectionStatus = 'connected'
    const msg: TerminalMessage = { type: 'input', data: 'test' }
    expect(cmd).toBeDefined()
    expect(cat).toBeDefined()
    expect(status).toBe('connected')
    expect(msg.type).toBe('input')
  })
})
