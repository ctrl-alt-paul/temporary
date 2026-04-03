/**
 * Error handling tests — verify custom error classes and error handler.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function readSrc(rel: string) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

describe('Custom error classes', () => {
  const src = readSrc('server/utils/errors.js')

  it('exports AppError base class', () => {
    expect(src).toContain('export class AppError extends Error')
    expect(src).toContain('this.statusCode = statusCode')
    expect(src).toContain('this.code = code')
  })

  it('exports NotFoundError with entity and id', () => {
    expect(src).toContain('export class NotFoundError extends AppError')
    expect(src).toContain('this.entity = entity')
    expect(src).toContain('this.entityId = id')
    expect(src).toContain("404, 'NOT_FOUND'")
  })

  it('exports ValidationError with details', () => {
    expect(src).toContain('export class ValidationError extends AppError')
    expect(src).toContain('this.details = details')
    expect(src).toContain("400, 'VALIDATION_ERROR'")
  })

  it('exports ConflictError (409)', () => {
    expect(src).toContain('export class ConflictError extends AppError')
    expect(src).toContain("409, 'CONFLICT'")
  })

  it('exports PipelineRunningError extending ConflictError', () => {
    expect(src).toContain('export class PipelineRunningError extends ConflictError')
    expect(src).toContain('this.projectId = projectId')
  })

  it('exports EngineError (503)', () => {
    expect(src).toContain('export class EngineError extends AppError')
    expect(src).toContain("503, 'ENGINE_ERROR'")
    expect(src).toContain('this.engine = engine')
  })
})

describe('Error handler middleware', () => {
  const src = readSrc('server/middleware/errorHandler.js')

  it('imports AppError from utils/errors.js', () => {
    expect(src).toContain("from '../utils/errors.js'")
  })

  it('exports errorHandler function', () => {
    expect(src).toContain('export function errorHandler(err, req, res)')
  })

  it('checks for headersSent', () => {
    expect(src).toContain('res.headersSent')
  })

  it('maps AppError instances to their status code', () => {
    expect(src).toContain('err instanceof AppError')
    expect(src).toContain('err.statusCode')
  })

  it('returns 500 for unknown errors', () => {
    expect(src).toContain("500, { error: 'Internal server error'")
  })
})

describe('Router integration', () => {
  const src = readSrc('server/router.js')

  it('imports errorHandler', () => {
    expect(src).toContain("import { errorHandler } from './middleware/errorHandler.js'")
  })

  it('uses errorHandler in catch block', () => {
    expect(src).toContain('errorHandler(err, req, res)')
  })
})

describe('Services use custom errors', () => {
  it('projectService uses NotFoundError', () => {
    const src = readSrc('server/services/projectService.js')
    expect(src).toContain("from '../utils/errors.js'")
    expect(src).toContain('NotFoundError')
  })

  it('taskService uses NotFoundError and ValidationError', () => {
    const src = readSrc('server/services/taskService.js')
    expect(src).toContain('NotFoundError')
    expect(src).toContain('ValidationError')
  })

  it('taskRunnerService uses PipelineRunningError', () => {
    const src = readSrc('server/services/taskRunnerService.js')
    expect(src).toContain('PipelineRunningError')
  })

  it('ideasService uses NotFoundError and ValidationError', () => {
    const src = readSrc('server/services/ideasService.js')
    expect(src).toContain('NotFoundError')
    expect(src).toContain('ValidationError')
  })
})
