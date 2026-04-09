/**
 * @module osValidationExecutor
 * Phase 3 Task 04 — definition-driven validation executor foundation.
 *
 * Pulls together every Phase 1–3 building block:
 *   - Phase 2 binding resolver picks the applicable validation definition
 *     for an attempt's scope (or the caller passes a definition_id directly)
 *   - Phase 3 evidence layer (os_attempts + os_artifacts) is the source of
 *     truth for what happened during the run
 *   - Phase 3 result layer (os_validation_results) is the structured output
 *
 * Two execution modes:
 *   1. Spec mode: the validation definition's published version content_body
 *      is a JSON object `{ version: 1, checks: [...] }`. Generic runner
 *      walks the checks list.
 *   2. Adapter mode: when the definition's content_body is not a check spec
 *      (e.g. the Phase 1 seeded `validation/task-completion` which is just
 *      metadata), an adapter keyed off the definition.key supplies a
 *      hardcoded checks list. Adapters are the bridge until validation
 *      definitions are migrated to the spec format in Phase 5.
 *
 * The executor is stateless: input is (attempt + definition), output is a
 * fresh os_validation_results row. Existing legacy validation services
 * (validationService.js, gateService.js, qaBugRoutingService.js, …) are
 * untouched — this is callable but not auto-triggered.
 *
 * Spec: docs/validation_playbooks_prompts_os/tasks/phase-3-evidence-runtime/04-build-validation-executor-foundation.md
 */
import * as defRepo from '../repos/osDefinitionRepo.js'
import * as evidence from './osEvidenceService.js'
import * as resultService from './osValidationResultService.js'
import * as bindingResolver from './osBindingResolver.js'
import { parseCheckSpec } from './osValidationCheckSpec.js'
import { NotFoundError, ValidationError } from '../utils/errors.js'

const VALID_CLASSIFICATIONS = [
  'execution_issue', 'playbook_gap', 'validation_gap', 'prompt_gap', 'infra_issue',
]

/**
 * Run validation against an attempt and emit a structured result row.
 *
 * @param {string} attemptId
 * @param {object} opts exactly one of `definition_id` or `binding_query` must be supplied
 * @param {string} [opts.definition_id] direct definition reference
 * @param {object} [opts.binding_query] passed to osBindingResolver.resolveAll;
 *   the first matching binding whose definition is type='validation' is used
 * @returns {object} the new os_validation_results row
 */
export function executeValidation(attemptId, opts = {}) {
  const attempt = evidence.getAttempt(attemptId) // 404 guard
  const definition = resolveDefinition(attempt, opts)

  const checks = loadChecks(definition)
  if (checks.length === 0) {
    return resultService.recordResult({
      attempt_id: attempt.id,
      validation_definition_id: definition.id,
      status: 'not_evaluable',
      summary: `No runnable checks for validation definition '${definition.key}'`,
      missing_evidence: [{ kind: 'check_spec', detail: 'definition has no checks (and no adapter)' }],
    })
  }

  const ctx = buildContext(attempt)
  const outcomes = checks.map(check => runCheck(check, ctx))
  const aggregated = aggregateOutcomes(outcomes)

  return resultService.recordResult({
    attempt_id: attempt.id,
    validation_definition_id: definition.id,
    status: aggregated.status,
    classification: aggregated.classification,
    alignment_score: aggregated.alignment_score,
    summary: aggregated.summary(definition),
    deviations: aggregated.deviations.length ? aggregated.deviations : undefined,
    missing_evidence: aggregated.missing_evidence.length ? aggregated.missing_evidence : undefined,
  })
}

// ─── definition resolution ─────────────────────────────────────────────────

function resolveDefinition(attempt, opts) {
  if (opts.definition_id) {
    const def = defRepo.findById(opts.definition_id)
    if (!def) throw new NotFoundError('definition', opts.definition_id)
    if (def.definition_type !== 'validation') {
      throw new ValidationError(
        `definition '${def.key}' is type '${def.definition_type}', expected 'validation'`
      )
    }
    return def
  }
  if (opts.binding_query) {
    const bindings = bindingResolver.resolveAll(opts.binding_query)
    for (const binding of bindings) {
      const def = defRepo.findById(binding.definition_id)
      if (def?.definition_type === 'validation') return def
    }
    throw new NotFoundError(
      'validation definition',
      `binding_query ${JSON.stringify(opts.binding_query)}`
    )
  }
  throw new ValidationError('executeValidation requires definition_id or binding_query')
}

// ─── check loading ─────────────────────────────────────────────────────────

/**
 * Load the checks list for a validation definition. Tries spec mode first
 * (parses the current published version's content_body via the validator);
 * falls back to an adapter when the content isn't a check spec.
 *
 * Tolerant parse: bad/empty JSON returns null and we fall through to the
 * adapter bridge. A malformed check spec (valid JSON but the wrong shape)
 * propagates as a ValidationError so silent failures are caught.
 */
function loadChecks(definition) {
  const versionId = definition.current_version_id
  const version = versionId ? defRepo.findVersionById(versionId) : null
  if (version?.content_body) {
    const spec = parseCheckSpec(version.content_body, { validKinds: CHECK_KINDS })
    if (spec) return spec.checks
  }
  const adapter = ADAPTERS[definition.key]
  return adapter ? adapter() : []
}

// ─── execution context ─────────────────────────────────────────────────────

function buildContext(attempt) {
  const artifacts = evidence.listArtifacts(attempt.id)
  const byType = new Map()
  for (const a of artifacts) {
    if (!byType.has(a.artifact_type)) byType.set(a.artifact_type, [])
    byType.get(a.artifact_type).push(a)
  }
  return { attempt, artifacts, byType }
}

// ─── check kinds ───────────────────────────────────────────────────────────

/**
 * Check spec shape:
 *   {
 *     id: string,
 *     kind: string,
 *     params: object,
 *     description?: string,
 *     classification_on_fail?: string,    // one of the 5 classifications
 *     evaluable_when_missing?: boolean,   // default false → missing evidence
 *                                         // counts as not_evaluable, not failed
 *   }
 *
 * Each runner returns one of:
 *   { kind: 'pass' }
 *   { kind: 'fail',  detail }
 *   { kind: 'missing', detail }   // evidence absent — counts toward not_evaluable
 */
const CHECK_RUNNERS = {
  artifact_present: (params, ctx) => {
    const list = ctx.byType.get(params.artifact_type) ?? []
    return list.length > 0
      ? { kind: 'pass' }
      : { kind: 'missing', detail: `no '${params.artifact_type}' artifact on attempt` }
  },

  artifact_excerpt_matches: (params, ctx) => {
    const list = ctx.byType.get(params.artifact_type) ?? []
    if (list.length === 0) {
      return { kind: 'missing', detail: `no '${params.artifact_type}' artifact on attempt` }
    }
    const re = new RegExp(params.pattern, params.flags ?? '')
    const hit = list.find(a => a.excerpt && re.test(a.excerpt))
    return hit
      ? { kind: 'pass' }
      : { kind: 'fail', detail: `no '${params.artifact_type}' excerpt matches ${re}` }
  },

  artifact_json_field_equals: (params, ctx) => {
    const list = ctx.byType.get(params.artifact_type) ?? []
    if (list.length === 0) {
      return { kind: 'missing', detail: `no '${params.artifact_type}' artifact on attempt` }
    }
    for (const artifact of list) {
      const body = artifact.excerpt ?? null
      if (!body) continue
      try {
        const value = JSON.parse(body)
        const actual = pickField(value, params.field)
        if (deepEqual(actual, params.value)) return { kind: 'pass' }
      } catch {
        // try the next artifact
      }
    }
    return {
      kind: 'fail',
      detail: `no '${params.artifact_type}' artifact has ${params.field}=${JSON.stringify(params.value)}`,
    }
  },

  attempt_status_equals: (params, ctx) => {
    return ctx.attempt.status === params.value
      ? { kind: 'pass' }
      : { kind: 'fail', detail: `attempt status='${ctx.attempt.status}', expected '${params.value}'` }
  },

  cost_below: (params, ctx) => {
    const cost = ctx.attempt.cost_usd ?? 0
    return cost < params.threshold
      ? { kind: 'pass' }
      : { kind: 'fail', detail: `attempt cost ${cost} >= threshold ${params.threshold}` }
  },
}

function runCheck(check, ctx) {
  const runner = CHECK_RUNNERS[check.kind]
  if (!runner) {
    return {
      check,
      result: { kind: 'fail', detail: `unknown check kind '${check.kind}'` },
    }
  }
  return { check, result: runner(check.params ?? {}, ctx) }
}

// ─── result aggregation ────────────────────────────────────────────────────

function aggregateOutcomes(outcomes) {
  const passed = outcomes.filter(o => o.result.kind === 'pass')
  const failed = outcomes.filter(o => o.result.kind === 'fail')
  const missing = outcomes.filter(o => o.result.kind === 'missing')

  let status
  if (failed.length === 0 && missing.length === 0) status = 'passed'
  else if (passed.length === 0 && failed.length === 0) status = 'not_evaluable'
  else if (failed.length > 0 && passed.length === 0 && missing.length === 0) status = 'failed'
  else status = 'partial'

  // Pick the first failed check's classification, falling back to the
  // first missing check's classification, falling back to null.
  const classifiedSource = failed.find(o => o.check.classification_on_fail)
    ?? missing.find(o => o.check.classification_on_fail)
  const classification = classifiedSource
    ? normaliseClassification(classifiedSource.check.classification_on_fail)
    : null

  const alignment_score = outcomes.length > 0 ? passed.length / outcomes.length : null

  return {
    status,
    classification,
    alignment_score,
    deviations: failed.map(o => ({
      check_id: o.check.id ?? null,
      check_kind: o.check.kind,
      detail: o.result.detail,
    })),
    missing_evidence: missing.map(o => ({
      check_id: o.check.id ?? null,
      check_kind: o.check.kind,
      detail: o.result.detail,
    })),
    summary: (def) =>
      `${def.key}: ${passed.length}/${outcomes.length} checks passed` +
      (failed.length ? `, ${failed.length} failed` : '') +
      (missing.length ? `, ${missing.length} missing evidence` : ''),
  }
}

function normaliseClassification(classification) {
  return VALID_CLASSIFICATIONS.includes(classification) ? classification : null
}

// ─── adapters: bridge for seeded validation definitions ────────────────────

/**
 * Adapter for the Phase 1 seeded `validation/task-completion` definition.
 * Encodes the four core checks currently in `validationService.js` as the
 * spec-format check list. Will be removed in Phase 5 once the definition's
 * content_body is migrated to the spec format directly.
 */
function taskCompletionAdapter() {
  return [
    {
      id: 'files_changed',
      kind: 'artifact_present',
      params: { artifact_type: 'file_manifest' },
      classification_on_fail: 'execution_issue',
      description: 'Deliverable must record at least one changed file',
    },
    {
      id: 'tests_present',
      kind: 'artifact_excerpt_matches',
      params: { artifact_type: 'file_manifest', pattern: 'test', flags: 'i' },
      classification_on_fail: 'execution_issue',
      description: 'Deliverable file manifest should mention a test file',
    },
    {
      id: 'validation_passed',
      kind: 'artifact_json_field_equals',
      params: { artifact_type: 'validation_result', field: 'passed', value: true },
      classification_on_fail: 'execution_issue',
      description: 'Legacy validation_json must report passed=true',
    },
    {
      id: 'final_message_present',
      kind: 'artifact_present',
      params: { artifact_type: 'final_message' },
      classification_on_fail: 'execution_issue',
      description: 'Attempt must end with a final message',
    },
  ]
}

const ADAPTERS = {
  'validation/task-completion': taskCompletionAdapter,
}

// ─── small utilities ───────────────────────────────────────────────────────

function pickField(obj, field) {
  if (!obj || typeof obj !== 'object') return undefined
  if (!field || !field.includes('.')) return obj[field]
  return field.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj)
}

function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a == null || b == null) return false
  if (typeof a !== 'object') return false
  return JSON.stringify(a) === JSON.stringify(b)
}

// ─── exposed names ────────────────────────────────────────────────────────

/**
 * The set of check kinds the executor knows how to run. Exported so the
 * publish-time validator can reject unknown kinds before they reach the
 * version table. Derived from CHECK_RUNNERS so the validator can never
 * drift from the runtime set.
 */
export const CHECK_KINDS = Object.keys(CHECK_RUNNERS)

export const _CHECK_RUNNERS = CHECK_RUNNERS
export const _ADAPTERS = ADAPTERS
