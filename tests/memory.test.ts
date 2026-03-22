/**
 * Memory API — backend unit tests
 *
 * Tests the pure helper functions from server/index.js without starting a server.
 * Covers: parseQmdStatus, parseQmdSearch, resolveWorkspacePath (path safety).
 */

import { describe, it, expect } from 'vitest'
import { homedir } from 'os'
import { join, resolve } from 'path'

// ── Re-implement helpers for testing (mirrors server/index.js exactly) ────────

const WORKSPACE = join(homedir(), '.openclaw', 'workspace')

function resolveWorkspacePath(relPath: string): string {
  const base = resolve(WORKSPACE)
  if (relPath.startsWith('/')) throw new Error('Path outside workspace')
  const target = resolve(join(base, relPath))
  if (!target.startsWith(base + '/') && target !== base) {
    throw new Error('Path outside workspace')
  }
  return target
}

function parseQmdStatus(raw: string) {
  const result: Record<string, unknown> = {
    indexPath: null, indexSizeKb: null,
    totalDocs: null, totalVectors: null, lastUpdated: null,
    collections: [], gpu: null, cpuCores: null,
  }
  const lines = raw.split('\n')
  for (const line of lines) {
    const l = line.trim()
    if (l.startsWith('Index:')) result.indexPath = l.replace('Index:', '').trim()
    if (l.startsWith('Size:')) result.indexSizeKb = l.replace('Size:', '').trim()
    if (l.startsWith('Total:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalDocs = parseInt(m[1], 10)
    }
    if (l.startsWith('Vectors:')) {
      const m = l.match(/(\d+)/)
      if (m) result.totalVectors = parseInt(m[1], 10)
    }
    if (l.startsWith('Updated:')) result.lastUpdated = l.replace('Updated:', '').trim()
    if (l.startsWith('GPU:')) result.gpu = l.replace('GPU:', '').trim()
    if (l.startsWith('CPU:')) result.cpuCores = l.replace('CPU:', '').trim()
  }
  const collMatch = raw.match(/Collections\n([\s\S]*?)\n(?:Examples|Models|Device|$)/m)
  if (collMatch) {
    const collLines = collMatch[1].split('\n').filter((l: string) => l.includes('qmd://'))
    result.collections = collLines.map((cl: string) => {
      const m = cl.match(/qmd:\/\/([^/]+)/)
      return m ? m[1] : null
    }).filter(Boolean)
  }
  return result
}

function parseQmdSearch(raw: string) {
  const results: Array<{ uri: string; score: string | null; snippet: string }> = []
  const blocks = raw.split(/\n(?=qmd:\/\/)/)
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (!lines[0]) continue
    const pathLine = lines[0].trim()
    const pathMatch = pathLine.match(/^(qmd:\/\/[^\s]+)/)
    if (!pathMatch) continue
    const uri = pathMatch[1]
    const scoreLine = lines.find(l => l.includes('Score:'))
    const score = scoreLine ? scoreLine.replace('Score:', '').trim() : null
    const atIdx = lines.findIndex(l => l.startsWith('@@'))
    const snippet = atIdx >= 0
      ? lines.slice(atIdx + 1).join('\n').trim()
      : lines.slice(1).filter(l => !l.includes('Score:')).join('\n').trim()
    results.push({ uri, score, snippet: snippet.slice(0, 500) })
  }
  return results
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('resolveWorkspacePath', () => {
  it('resolves a valid workspace-relative path', () => {
    const result = resolveWorkspacePath('MEMORY.md')
    expect(result).toBe(join(WORKSPACE, 'MEMORY.md'))
  })

  it('resolves a nested valid path', () => {
    const result = resolveWorkspacePath('context/projects.md')
    expect(result).toBe(join(WORKSPACE, 'context/projects.md'))
  })

  it('resolves memory/ daily log path', () => {
    const result = resolveWorkspacePath('memory/2026-03-22.md')
    expect(result).toBe(join(WORKSPACE, 'memory/2026-03-22.md'))
  })

  it('throws for path traversal attempt (../../etc/passwd)', () => {
    expect(() => resolveWorkspacePath('../../etc/passwd')).toThrow('Path outside workspace')
  })

  it('throws for absolute path outside workspace', () => {
    expect(() => resolveWorkspacePath('/etc/passwd')).toThrow('Path outside workspace')
  })

  it('throws for path that starts with workspace but escapes via ..', () => {
    expect(() => resolveWorkspacePath('context/../../outside')).toThrow('Path outside workspace')
  })
})

describe('parseQmdStatus', () => {
  const SAMPLE = `QMD Status

Index: /home/paul/.cache/qmd/index.sqlite
Size:  5.7 MB

Documents
  Total:    182 files indexed
  Vectors:  478 embedded
  Updated:  31m ago

Collections
  workspace (qmd://workspace/)
    Pattern:  **/*.md
    Files:    182 (updated 31m ago)

Device
  GPU:      none (running on CPU — models will be slow)
  CPU:      8 math cores`

  it('parses totalDocs', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.totalDocs).toBe(182)
  })

  it('parses totalVectors', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.totalVectors).toBe(478)
  })

  it('parses lastUpdated', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.lastUpdated).toBe('31m ago')
  })

  it('parses indexPath', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.indexPath).toBe('/home/paul/.cache/qmd/index.sqlite')
  })

  it('parses indexSizeKb', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.indexSizeKb).toBe('5.7 MB')
  })

  it('parses gpu', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.gpu).toContain('none')
  })

  it('parses cpuCores', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.cpuCores).toBe('8 math cores')
  })

  it('parses collections', () => {
    const r = parseQmdStatus(SAMPLE)
    expect(r.collections).toContain('workspace')
  })

  it('handles empty/garbage input gracefully', () => {
    const r = parseQmdStatus('')
    expect(r.totalDocs).toBeNull()
    expect(r.collections).toEqual([])
  })
})

describe('parseQmdSearch', () => {
  const SAMPLE = `qmd://workspace/MEMORY.md:3 #7c8db1
Title: MEMORY.md - Long-Term Memory
Score:  89%

@@ -2,4 @@ (1 before, 10 after)

# Paul
- Brisbane, Australia

qmd://workspace/context/projects.md:19 #7c8db1
Title: Projects
Score:  72%

@@ -18,4 @@ (17 before, 6 after)

## Bankaroo
- CDR-first, local SQLite bill`

  it('parses two results', () => {
    const r = parseQmdSearch(SAMPLE)
    expect(r).toHaveLength(2)
  })

  it('parses URI correctly', () => {
    const r = parseQmdSearch(SAMPLE)
    expect(r[0].uri).toBe('qmd://workspace/MEMORY.md:3')
    expect(r[1].uri).toBe('qmd://workspace/context/projects.md:19')
  })

  it('parses score correctly', () => {
    const r = parseQmdSearch(SAMPLE)
    expect(r[0].score).toBe('89%')
    expect(r[1].score).toBe('72%')
  })

  it('parses snippet (after @@ line)', () => {
    const r = parseQmdSearch(SAMPLE)
    expect(r[0].snippet).toContain('Paul')
  })

  it('returns empty array for empty input', () => {
    expect(parseQmdSearch('')).toEqual([])
  })

  it('returns empty array for non-matching input', () => {
    expect(parseQmdSearch('No results found')).toEqual([])
  })

  it('caps snippet at 500 chars', () => {
    const longSnippet = 'x'.repeat(600)
    const input = `qmd://workspace/test.md #abc\nScore:  50%\n\n@@ -1,1 @@\n\n${longSnippet}`
    const r = parseQmdSearch(input)
    expect(r[0].snippet.length).toBeLessThanOrEqual(500)
  })
})
