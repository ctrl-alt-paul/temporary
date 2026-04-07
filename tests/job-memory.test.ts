/**
 * Tests for jobMemoryService — memory file CRUD for scheduled general jobs.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

// Use a temp directory to avoid polluting real memory dir
const TEST_DIR = join('/tmp', `job-memory-test-${Date.now()}`)

// We need to mock the MEMORY_DIR constant. The simplest approach is to
// test the service functions directly after importing, using unique job IDs
// that won't collide. Since the service uses a fixed dir, we test via the
// public API with real filesystem operations in the actual memory dir,
// cleaning up after each test.

let mem: typeof import('../server/services/jobMemoryService.js')

beforeEach(async () => {
  mem = await import('../server/services/jobMemoryService.js')
})

afterEach(() => {
  // Clean up any test files we created
  // (We use unique UUIDs so collisions with real data are near-impossible)
})

describe('jobMemoryService', () => {
  const testId = () => `test-${randomUUID()}`

  describe('getMemoryPath()', () => {
    it('returns a .md file path containing the job id', () => {
      const id = testId()
      const path = mem.getMemoryPath(id)
      expect(path).toContain(id)
      expect(path).toMatch(/\.md$/)
      expect(path).toContain('scheduled-job-memory')
    })
  })

  describe('ensureMemoryFile()', () => {
    it('creates a stub file if none exists', () => {
      const id = testId()
      const path = mem.ensureMemoryFile(id)
      expect(existsSync(path)).toBe(true)
      // Clean up
      unlinkSync(path)
    })

    it('returns existing file path without overwriting', () => {
      const id = testId()
      const path = mem.ensureMemoryFile(id)
      // Write custom content
      writeFileSync(path, 'custom content', 'utf-8')
      // Call again — should not overwrite
      const path2 = mem.ensureMemoryFile(id)
      expect(path2).toBe(path)
      const { readFileSync } = require('node:fs')
      expect(readFileSync(path, 'utf-8')).toBe('custom content')
      // Clean up
      unlinkSync(path)
    })

    it('stub contains expected frontmatter fields', () => {
      const id = testId()
      const path = mem.ensureMemoryFile(id)
      const { readFileSync } = require('node:fs')
      const content = readFileSync(path, 'utf-8')
      expect(content).toContain('status: not_yet_run')
      expect(content).toContain('context:')
      expect(content).toContain('last_output:')
      expect(content).toContain('agent_notes:')
      // Must NOT contain schedule/time instructions
      expect(content).not.toContain('cron')
      expect(content).not.toContain('schedule')
      // Clean up
      unlinkSync(path)
    })
  })

  describe('readMemory()', () => {
    it('returns exists=false for nonexistent file', () => {
      const id = testId()
      const result = mem.readMemory(id)
      expect(result.exists).toBe(false)
      expect(result.content).toBeNull()
      expect(result.path).toContain(id)
    })

    it('returns content for existing file', () => {
      const id = testId()
      mem.ensureMemoryFile(id)
      const result = mem.readMemory(id)
      expect(result.exists).toBe(true)
      expect(result.content).toContain('status: not_yet_run')
      // Clean up
      unlinkSync(result.path)
    })
  })

  describe('deleteMemory()', () => {
    it('deletes existing memory file', () => {
      const id = testId()
      const path = mem.ensureMemoryFile(id)
      expect(existsSync(path)).toBe(true)
      const deleted = mem.deleteMemory(id)
      expect(deleted).toBe(true)
      expect(existsSync(path)).toBe(false)
    })

    it('returns false for nonexistent file', () => {
      const id = testId()
      expect(mem.deleteMemory(id)).toBe(false)
    })
  })
})
