/**
 * @module osBindingResolver
 * Deterministic precedence resolution for os_bindings. Given a query scope,
 * returns the matching binding(s) ordered by specificity. Replaces the
 * implicit assembly rules currently scattered across orchestratorService.
 *
 * Precedence rules (per spec):
 *  - more specific bindings beat more generic ones
 *  - task_type binding beats department-only binding
 *  - project-specific binding beats general binding
 *  - engine-specific binding beats engine-agnostic binding
 *
 * Specificity is computed as a weighted sum of which scope dimensions are
 * pinned (non-null) on the binding, plus the binding's own `priority` field
 * as a caller-controlled tiebreaker.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-2-definition-layer/02-implement-binding-model-and-resolver.md
 */
import * as bindingRepo from '../repos/osBindingRepo.js'
import { ValidationError, ConflictError } from '../utils/errors.js'
import { VALID_BINDING_TYPES } from './osBindingService.js'

/**
 * Per-dimension specificity weights. Higher = more dominant.
 *
 * Order chosen so:
 *  - project_id dominates everything (project-specific > general)
 *  - task_type beats stage / department (task-level > stage > department)
 *  - engine_type beats nothing else specifically but contributes when present
 */
const DIMENSION_WEIGHTS = {
  project_id:    100,
  task_type:      50,
  stage:          30,
  runtime_type:   20,
  engine_type:    15,
  department_id:  10,
}

const DIMENSIONS = Object.keys(DIMENSION_WEIGHTS)

/**
 * Resolve all matching bindings for a scope query, sorted by specificity
 * descending. Each result row carries the original binding fields plus a
 * computed `_score` and `_specificity` for inspection/debug.
 *
 * @param {object} query
 * @param {string} query.binding_type required
 * @param {string} [query.department_id]
 * @param {string} [query.stage]
 * @param {string} [query.task_type]
 * @param {string} [query.runtime_type]
 * @param {string} [query.engine_type]
 * @param {string} [query.project_id]
 */
export function resolveAll(query) {
  validateQuery(query)
  const matches = bindingRepo.findMatchingScope(query)
  const scored = matches.map(scoreBinding)
  scored.sort((a, b) => b._score - a._score)
  return scored
}

/**
 * Resolve the single most-specific binding for a scope. Returns null when
 * no bindings match. Throws ConflictError when two bindings tie at the top
 * (ambiguous match).
 */
export function resolve(query) {
  const all = resolveAll(query)
  if (all.length === 0) return null
  if (all.length === 1) return all[0]

  const top = all[0]
  const runnerUp = all[1]
  if (top._score === runnerUp._score) {
    throw new ConflictError(
      `ambiguous binding resolution for ${query.binding_type}: ` +
      `bindings ${top.id} and ${runnerUp.id} are equally specific (score ${top._score}). ` +
      `Adjust priority or scope to disambiguate.`
    )
  }
  return top
}

/** Compute the specificity + priority score for a single binding row. */
export function scoreBinding(binding) {
  let specificity = 0
  for (const dim of DIMENSIONS) {
    if (binding[dim] != null) specificity += DIMENSION_WEIGHTS[dim]
  }
  const priority = binding.priority ?? 0
  return {
    ...binding,
    _specificity: specificity,
    _score: specificity + priority,
  }
}

function validateQuery(query) {
  if (!query?.binding_type) {
    throw new ValidationError('resolve query requires binding_type')
  }
  if (!VALID_BINDING_TYPES.includes(query.binding_type)) {
    throw new ValidationError(`binding_type must be one of ${VALID_BINDING_TYPES.join(', ')}`)
  }
}

export const _DIMENSION_WEIGHTS = DIMENSION_WEIGHTS
