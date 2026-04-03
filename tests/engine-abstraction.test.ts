/**
 * Engine abstraction tests — verify engine modules and prompt builders.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function readSrc(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

describe('Engine modules', () => {
  it('engines directory has the expected files', () => {
    const files = readdirSync(join(ROOT, 'server', 'engines')).sort()
    expect(files).toEqual([
      'claudeCodeEngine.js',
      'cursorEngine.js',
      'engineInterface.js',
      'spawnRunner.js',
    ])
  })

  it('claudeCodeEngine exports required interface functions', () => {
    const src = readSrc('server/engines/claudeCodeEngine.js')
    expect(src).toContain('export function getCommand()')
    expect(src).toContain('export function buildTaskArgs(')
    expect(src).toContain('export function buildChatArgs(')
    expect(src).toContain('export function parseStreamResult(')
    expect(src).toContain('export function parseJsonResult(')
    expect(src).toContain('export function cleanup(')
    expect(src).toContain('export function detectRateLimit(')
    expect(src).toContain('export function detectAuthError(')
  })

  it('cursorEngine exports required interface functions', () => {
    const src = readSrc('server/engines/cursorEngine.js')
    expect(src).toContain('export function getCommand()')
    expect(src).toContain('export function buildTaskArgs(')
    expect(src).toContain('export function parseResult(')
    expect(src).toContain('export function cleanup(')
    expect(src).toContain('export function detectAuthError(')
  })

  it('spawnRunner exports constants and spawnWithMonitoring', () => {
    const src = readSrc('server/engines/spawnRunner.js')
    expect(src).toContain('export const DEFAULT_HARD_TIMEOUT_MS')
    expect(src).toContain('export const STALL_WARN_MS')
    expect(src).toContain('export const STALL_KILL_MS')
    expect(src).toContain('export function spawnWithMonitoring(')
  })

  it('engineInterface documents the contract', () => {
    const src = readSrc('server/engines/engineInterface.js')
    expect(src).toContain('buildTaskArgs')
    expect(src).toContain('buildChatArgs')
    expect(src).toContain('parseResult')
    expect(src).toContain('cleanup')
  })
})

describe('cliEngineService uses engine modules', () => {
  const src = readSrc('server/services/cliEngineService.js')

  it('imports engine modules', () => {
    expect(src).toContain("from '../engines/claudeCodeEngine.js'")
    expect(src).toContain("from '../engines/cursorEngine.js'")
    expect(src).toContain("from '../engines/spawnRunner.js'")
  })

  it('has engine registry', () => {
    expect(src).toContain("'claude-code': claudeCodeEngine")
    expect(src).toContain("'cursor': cursorEngine")
  })

  it('delegates arg building to engines', () => {
    expect(src).toContain('eng.buildTaskArgs(')
    expect(src).toContain('eng.getCommand()')
    expect(src).toContain('claudeCodeEngine.buildChatArgs(')
  })

  it('delegates parsing to engines', () => {
    expect(src).toContain('claudeCodeEngine.parseStreamResult(')
    expect(src).toContain('cursorEngine.parseResult(')
    expect(src).toContain('claudeCodeEngine.parseJsonResult(')
  })

  it('delegates cleanup to engines', () => {
    expect(src).toContain('eng.cleanup(')
  })

  it('no longer has local buildCliArgs function', () => {
    expect(src).not.toMatch(/^function buildCliArgs\(/m)
  })

  it('no longer has local parseStreamJsonResult function', () => {
    expect(src).not.toMatch(/^function parseStreamJsonResult\(/m)
  })
})

describe('Prompt builders', () => {
  it('prompts directory has expected files', () => {
    const files = readdirSync(join(ROOT, 'server', 'prompts')).sort()
    expect(files).toContain('ideasLabPromptBuilder.js')
    expect(files).toContain('taskPromptBuilder.js')
    expect(files).toContain('projectChatPromptBuilder.js')
  })

  it('ideasLabPromptBuilder exports buildIdeasLabSystemPrompt', () => {
    const src = readSrc('server/prompts/ideasLabPromptBuilder.js')
    expect(src).toContain('export function buildIdeasLabSystemPrompt(')
    expect(src).toContain('Ideas Lab Mode')
    expect(src).toContain('canvas:extract')
  })

  it('canvasExtractor no longer exports buildIdeasLabSystemPrompt', () => {
    const src = readSrc('server/services/canvasExtractor.js')
    expect(src).not.toContain('export function buildIdeasLabSystemPrompt')
  })

  it('ideas route imports from ideasLabPromptBuilder', () => {
    const src = readSrc('server/routes/ideas.js')
    expect(src).toContain("from '../prompts/ideasLabPromptBuilder.js'")
    expect(src).toContain('buildIdeasLabSystemPrompt')
  })
})
