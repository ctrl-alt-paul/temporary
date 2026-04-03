/**
 * @module errors
 * Custom error classes for structured error handling.
 * Each error class carries a statusCode and machine-readable code
 * for the global error handler to map to HTTP responses.
 */

export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message)
    this.name = this.constructor.name
    this.statusCode = statusCode
    this.code = code
  }
}

export class NotFoundError extends AppError {
  constructor(entity, id) {
    super(`${entity} not found${id ? `: ${id}` : ''}`, 404, 'NOT_FOUND')
    this.entity = entity
    this.entityId = id
  }
}

export class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, 400, 'VALIDATION_ERROR')
    this.details = details
  }
}

export class ConflictError extends AppError {
  constructor(message) {
    super(message, 409, 'CONFLICT')
  }
}

export class PipelineRunningError extends ConflictError {
  constructor(projectId) {
    super(`Pipeline is running for project ${projectId}. Stop the pipeline first.`)
    this.projectId = projectId
  }
}

export class EngineError extends AppError {
  constructor(message, engine) {
    super(message, 503, 'ENGINE_ERROR')
    this.engine = engine
  }
}
