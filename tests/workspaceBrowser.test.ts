/**
 * Tests for workspace browser backend service — path safety, file operations.
 * @module tests/workspaceBrowser.test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Import the service under test
import {
  WORKSPACE_ROOT,
  safeResolve,
  getWorkspaceTree,
  getWorkspaceFileContent,
  searchWorkspace,
  writeWorkspaceFile,
  createWorkspaceFolder,
  renameWorkspaceItem,
  deleteWorkspaceItem,
  checkConflict,
  copyWorkspaceItem,
  moveWorkspaceItem,
  duplicateWorkspaceItem,
} from '../server/services/workspaceBrowserService.js'

// ─── Test fixtures ──────────────────────────────────────────────────

const TEST_DIR = join(WORKSPACE_ROOT, '__test_workspace_browser__')

beforeAll(() => {
  mkdirSync(TEST_DIR, { recursive: true })
  writeFileSync(join(TEST_DIR, 'hello.txt'), 'Hello workspace')
  writeFileSync(join(TEST_DIR, 'data.json'), '{"key":"value"}')
  mkdirSync(join(TEST_DIR, 'subdir'), { recursive: true })
  writeFileSync(join(TEST_DIR, 'subdir', 'nested.md'), '# Nested file')
})

afterAll(() => {
  rmSync(TEST_DIR, { recursive: true, force: true })
})

// ─── Path Safety ────────────────────────────────────────────────────

describe('safeResolve', () => {
  it('resolves a valid relative path', () => {
    const result = safeResolve('workspace')
    expect(result).toBe(join(WORKSPACE_ROOT, 'workspace'))
  })

  it('resolves empty string to workspace root', () => {
    expect(safeResolve('')).toBe(WORKSPACE_ROOT)
  })

  it('rejects absolute paths', () => {
    expect(safeResolve('/etc/passwd')).toBeNull()
    expect(safeResolve('/home')).toBeNull()
  })

  it('rejects path traversal with ../', () => {
    expect(safeResolve('../../../etc/passwd')).toBeNull()
    expect(safeResolve('workspace/../../etc/passwd')).toBeNull()
  })

  it('rejects path traversal with encoded segments', () => {
    // After decoding, these still resolve outside root
    expect(safeResolve('..%2F..%2Fetc%2Fpasswd')).not.toBeNull() // This stays inside as literal filename
    // But actual .. traversal is caught by resolve
    expect(safeResolve('foo/../../../../etc/passwd')).toBeNull()
  })

  it('rejects null bytes', () => {
    expect(safeResolve('foo\0bar')).toBeNull()
  })

  it('rejects null/undefined input', () => {
    expect(safeResolve(null as any)).toBeNull()
    expect(safeResolve(undefined as any)).toBeNull()
  })
})

// ─── File Tree ──────────────────────────────────────────────────────

describe('getWorkspaceTree', () => {
  it('returns the tree for a valid sub-path', () => {
    const tree = getWorkspaceTree('__test_workspace_browser__')
    expect(tree).not.toBeNull()
    expect(tree!.name).toBe('__test_workspace_browser__')
    expect(tree!.type).toBe('dir')
    expect(tree!.children).toBeDefined()
    expect(tree!.children!.length).toBeGreaterThanOrEqual(3)
  })

  it('returns the full workspace tree for empty path', () => {
    const tree = getWorkspaceTree('')
    expect(tree).not.toBeNull()
    expect(tree!.type).toBe('dir')
  })

  it('returns null for non-existent path', () => {
    expect(getWorkspaceTree('nonexistent_dir_xyz')).toBeNull()
  })

  it('returns null for a file path (not a directory)', () => {
    expect(getWorkspaceTree('__test_workspace_browser__/hello.txt')).toBeNull()
  })

  it('sorts directories before files', () => {
    const tree = getWorkspaceTree('__test_workspace_browser__')!
    const types = tree.children!.map(c => c.type)
    const firstFileIdx = types.indexOf('file')
    const lastDirIdx = types.lastIndexOf('dir')
    if (firstFileIdx >= 0 && lastDirIdx >= 0) {
      expect(lastDirIdx).toBeLessThan(firstFileIdx)
    }
  })
})

// ─── File Content ───────────────────────────────────────────────────

describe('getWorkspaceFileContent', () => {
  it('reads a text file', () => {
    const result = getWorkspaceFileContent('__test_workspace_browser__/hello.txt')
    expect(result).not.toBeNull()
    expect(result!.content).toBe('Hello workspace')
    expect(result!.binary).toBe(false)
    expect(result!.size).toBeGreaterThan(0)
  })

  it('reads a nested file', () => {
    const result = getWorkspaceFileContent('__test_workspace_browser__/subdir/nested.md')
    expect(result).not.toBeNull()
    expect(result!.content).toBe('# Nested file')
  })

  it('returns null for non-existent file', () => {
    expect(getWorkspaceFileContent('__test_workspace_browser__/nope.txt')).toBeNull()
  })

  it('returns null for directory path', () => {
    expect(getWorkspaceFileContent('__test_workspace_browser__/subdir')).toBeNull()
  })

  it('rejects path traversal', () => {
    expect(getWorkspaceFileContent('../../../etc/passwd')).toBeNull()
  })
})

// ─── Search ─────────────────────────────────────────────────────────

describe('searchWorkspace', () => {
  it('finds files by name substring', () => {
    const results = searchWorkspace('hello')
    expect(results.length).toBeGreaterThanOrEqual(1)
    expect(results.some(r => r.name === 'hello.txt')).toBe(true)
  })

  it('finds directories by name', () => {
    const results = searchWorkspace('__test_workspace')
    expect(results.some(r => r.type === 'dir')).toBe(true)
  })

  it('is case-insensitive', () => {
    const results = searchWorkspace('HELLO')
    expect(results.some(r => r.name === 'hello.txt')).toBe(true)
  })

  it('returns empty for short queries', () => {
    expect(searchWorkspace('a')).toEqual([])
    expect(searchWorkspace('')).toEqual([])
  })
})

// ─── Mutating Operations ────────────────────────────────────────────

describe('writeWorkspaceFile', () => {
  it('creates a new file', () => {
    const result = writeWorkspaceFile('__test_workspace_browser__/new-file.txt', 'new content')
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'new-file.txt'))).toBe(true)
    expect(readFileSync(join(TEST_DIR, 'new-file.txt'), 'utf8')).toBe('new content')
  })

  it('overwrites an existing file', () => {
    writeWorkspaceFile('__test_workspace_browser__/overwrite.txt', 'v1')
    const result = writeWorkspaceFile('__test_workspace_browser__/overwrite.txt', 'v2')
    expect(result.ok).toBe(true)
    expect(readFileSync(join(TEST_DIR, 'overwrite.txt'), 'utf8')).toBe('v2')
  })

  it('rejects path traversal', () => {
    const result = writeWorkspaceFile('../../etc/evil', 'bad')
    expect(result.ok).toBe(false)
  })

  it('rejects writing to workspace root', () => {
    const result = writeWorkspaceFile('', 'bad')
    expect(result.ok).toBe(false)
  })
})

describe('createWorkspaceFolder', () => {
  it('creates a new folder', () => {
    const result = createWorkspaceFolder('__test_workspace_browser__/new-folder')
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'new-folder'))).toBe(true)
  })

  it('rejects duplicate folder', () => {
    createWorkspaceFolder('__test_workspace_browser__/dup-folder')
    const result = createWorkspaceFolder('__test_workspace_browser__/dup-folder')
    expect(result.ok).toBe(false)
  })

  it('rejects path traversal', () => {
    const result = createWorkspaceFolder('../../../tmp/evil')
    expect(result.ok).toBe(false)
  })
})

describe('renameWorkspaceItem', () => {
  it('renames a file', () => {
    writeWorkspaceFile('__test_workspace_browser__/rename-src.txt', 'rename me')
    const result = renameWorkspaceItem(
      '__test_workspace_browser__/rename-src.txt',
      '__test_workspace_browser__/rename-dst.txt',
    )
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'rename-dst.txt'))).toBe(true)
    expect(existsSync(join(TEST_DIR, 'rename-src.txt'))).toBe(false)
  })

  it('rejects rename if source does not exist', () => {
    const result = renameWorkspaceItem(
      '__test_workspace_browser__/nonexistent.txt',
      '__test_workspace_browser__/whatever.txt',
    )
    expect(result.ok).toBe(false)
  })

  it('rejects rename with path traversal', () => {
    const result = renameWorkspaceItem(
      '__test_workspace_browser__/hello.txt',
      '../../../tmp/evil.txt',
    )
    expect(result.ok).toBe(false)
  })
})

describe('deleteWorkspaceItem', () => {
  it('deletes a file', () => {
    writeWorkspaceFile('__test_workspace_browser__/delete-me.txt', 'bye')
    const result = deleteWorkspaceItem('__test_workspace_browser__/delete-me.txt')
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'delete-me.txt'))).toBe(false)
  })

  it('deletes a directory recursively', () => {
    createWorkspaceFolder('__test_workspace_browser__/delete-dir')
    writeWorkspaceFile('__test_workspace_browser__/delete-dir/child.txt', 'child')
    const result = deleteWorkspaceItem('__test_workspace_browser__/delete-dir')
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'delete-dir'))).toBe(false)
  })

  it('rejects deleting workspace root', () => {
    const result = deleteWorkspaceItem('')
    expect(result.ok).toBe(false)
  })

  it('rejects path traversal on delete', () => {
    const result = deleteWorkspaceItem('../../../tmp')
    expect(result.ok).toBe(false)
  })

  it('returns error for non-existent item', () => {
    const result = deleteWorkspaceItem('__test_workspace_browser__/ghost.txt')
    expect(result.ok).toBe(false)
  })
})

// ─── Conflict Detection ────────────────────────────────────────────

describe('checkConflict', () => {
  it('detects an existing file', () => {
    const result = checkConflict('__test_workspace_browser__/hello.txt')
    expect(result.exists).toBe(true)
    expect(result.type).toBe('file')
  })

  it('detects an existing directory', () => {
    const result = checkConflict('__test_workspace_browser__/subdir')
    expect(result.exists).toBe(true)
    expect(result.type).toBe('dir')
  })

  it('returns false for non-existent path', () => {
    const result = checkConflict('__test_workspace_browser__/nonexistent.xyz')
    expect(result.exists).toBe(false)
  })

  it('returns false for invalid path', () => {
    const result = checkConflict('/etc/passwd')
    expect(result.exists).toBe(false)
  })
})

// ─── Copy Operations ──────────────────────────────────────────────

describe('copyWorkspaceItem', () => {
  it('copies a file to a new location', () => {
    writeWorkspaceFile('__test_workspace_browser__/copy-src.txt', 'copy me')
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/copy-src.txt',
      '__test_workspace_browser__/copy-dst.txt',
    )
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'copy-src.txt'))).toBe(true) // source preserved
    expect(readFileSync(join(TEST_DIR, 'copy-dst.txt'), 'utf8')).toBe('copy me')
  })

  it('copies a directory recursively', () => {
    createWorkspaceFolder('__test_workspace_browser__/copy-dir-src')
    writeWorkspaceFile('__test_workspace_browser__/copy-dir-src/child.txt', 'child content')
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/copy-dir-src',
      '__test_workspace_browser__/copy-dir-dst',
    )
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'copy-dir-src', 'child.txt'))).toBe(true) // source preserved
    expect(readFileSync(join(TEST_DIR, 'copy-dir-dst', 'child.txt'), 'utf8')).toBe('child content')
  })

  it('rejects copy when destination exists without overwrite', () => {
    writeWorkspaceFile('__test_workspace_browser__/copy-conflict-a.txt', 'a')
    writeWorkspaceFile('__test_workspace_browser__/copy-conflict-b.txt', 'b')
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/copy-conflict-a.txt',
      '__test_workspace_browser__/copy-conflict-b.txt',
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain('already exists')
  })

  it('allows copy with overwrite flag', () => {
    writeWorkspaceFile('__test_workspace_browser__/copy-ow-src.txt', 'new')
    writeWorkspaceFile('__test_workspace_browser__/copy-ow-dst.txt', 'old')
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/copy-ow-src.txt',
      '__test_workspace_browser__/copy-ow-dst.txt',
      true,
    )
    expect(result.ok).toBe(true)
    expect(readFileSync(join(TEST_DIR, 'copy-ow-dst.txt'), 'utf8')).toBe('new')
  })

  it('rejects copying a folder into itself', () => {
    createWorkspaceFolder('__test_workspace_browser__/self-copy')
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/self-copy',
      '__test_workspace_browser__/self-copy/inner',
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain('into itself')
  })

  it('rejects path traversal on copy source', () => {
    const result = copyWorkspaceItem(
      '../../../etc/passwd',
      '__test_workspace_browser__/stolen.txt',
    )
    expect(result.ok).toBe(false)
  })

  it('rejects path traversal on copy destination', () => {
    const result = copyWorkspaceItem(
      '__test_workspace_browser__/hello.txt',
      '../../../tmp/evil.txt',
    )
    expect(result.ok).toBe(false)
  })
})

// ─── Move Operations ──────────────────────────────────────────────

describe('moveWorkspaceItem', () => {
  it('moves a file to a new location', () => {
    writeWorkspaceFile('__test_workspace_browser__/move-src.txt', 'move me')
    const result = moveWorkspaceItem(
      '__test_workspace_browser__/move-src.txt',
      '__test_workspace_browser__/move-dst.txt',
    )
    expect(result.ok).toBe(true)
    expect(existsSync(join(TEST_DIR, 'move-src.txt'))).toBe(false) // source removed
    expect(readFileSync(join(TEST_DIR, 'move-dst.txt'), 'utf8')).toBe('move me')
  })

  it('rejects move when destination exists without overwrite', () => {
    writeWorkspaceFile('__test_workspace_browser__/move-conf-a.txt', 'a')
    writeWorkspaceFile('__test_workspace_browser__/move-conf-b.txt', 'b')
    const result = moveWorkspaceItem(
      '__test_workspace_browser__/move-conf-a.txt',
      '__test_workspace_browser__/move-conf-b.txt',
    )
    expect(result.ok).toBe(false)
  })

  it('allows move with overwrite', () => {
    writeWorkspaceFile('__test_workspace_browser__/move-ow-a.txt', 'new')
    writeWorkspaceFile('__test_workspace_browser__/move-ow-b.txt', 'old')
    const result = moveWorkspaceItem(
      '__test_workspace_browser__/move-ow-a.txt',
      '__test_workspace_browser__/move-ow-b.txt',
      true,
    )
    expect(result.ok).toBe(true)
    expect(readFileSync(join(TEST_DIR, 'move-ow-b.txt'), 'utf8')).toBe('new')
    expect(existsSync(join(TEST_DIR, 'move-ow-a.txt'))).toBe(false)
  })

  it('rejects moving a folder into itself', () => {
    createWorkspaceFolder('__test_workspace_browser__/self-move')
    const result = moveWorkspaceItem(
      '__test_workspace_browser__/self-move',
      '__test_workspace_browser__/self-move/inner',
    )
    expect(result.ok).toBe(false)
  })

  it('rejects path traversal on move', () => {
    writeWorkspaceFile('__test_workspace_browser__/move-trav.txt', 'data')
    const result = moveWorkspaceItem(
      '__test_workspace_browser__/move-trav.txt',
      '../../../tmp/evil.txt',
    )
    expect(result.ok).toBe(false)
  })
})

// ─── Duplicate Operations ─────────────────────────────────────────

describe('duplicateWorkspaceItem', () => {
  it('duplicates a file with (copy) suffix', () => {
    writeWorkspaceFile('__test_workspace_browser__/dup-me.txt', 'original')
    const result = duplicateWorkspaceItem('__test_workspace_browser__/dup-me.txt')
    expect(result.ok).toBe(true)
    expect(result.newPath).toContain('dup-me (copy).txt')
    expect(readFileSync(join(TEST_DIR, 'dup-me (copy).txt'), 'utf8')).toBe('original')
  })

  it('increments suffix on subsequent duplicates', () => {
    writeWorkspaceFile('__test_workspace_browser__/dup-inc.txt', 'v1')
    duplicateWorkspaceItem('__test_workspace_browser__/dup-inc.txt') // creates (copy)
    const result = duplicateWorkspaceItem('__test_workspace_browser__/dup-inc.txt') // creates (copy 2)
    expect(result.ok).toBe(true)
    expect(result.newPath).toContain('dup-inc (copy 2).txt')
  })

  it('duplicates a directory', () => {
    createWorkspaceFolder('__test_workspace_browser__/dup-dir')
    writeWorkspaceFile('__test_workspace_browser__/dup-dir/inside.txt', 'inner')
    const result = duplicateWorkspaceItem('__test_workspace_browser__/dup-dir')
    expect(result.ok).toBe(true)
    expect(result.newPath).toContain('dup-dir (copy)')
    expect(existsSync(join(TEST_DIR, 'dup-dir (copy)', 'inside.txt'))).toBe(true)
  })

  it('rejects duplicate of non-existent item', () => {
    const result = duplicateWorkspaceItem('__test_workspace_browser__/no-exist.txt')
    expect(result.ok).toBe(false)
  })

  it('rejects path traversal on duplicate', () => {
    const result = duplicateWorkspaceItem('../../../etc/passwd')
    expect(result.ok).toBe(false)
  })
})
